"""Small bounded in-process counters. Each API worker flushes its own interval."""
import asyncio
import json
import os
import time
from collections import Counter, deque
from contextlib import asynccontextmanager, suppress
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from app.core.clock import center_local_now
from app.core.logger import logger
from app.database.database import get_worker_session_factory
from app.models.admin import MetricSample
from app.modules.admin.repository import online


class Counters:
    def __init__(self):
        self.streams = 0
        self.reset()

    def reset(self):
        self.since = time.monotonic()
        self.latency = Counter()
        self.errors = 0


counters = Counters()
live = Counters()
_window = deque(maxlen=5)
# The four Uvicorn workers share a private container tmpfs, not Python globals.
# Only anonymous counters go here. Historical SQL samples keep their 30s cadence.
_shared = Path("/dev/shm") / f"vision-metrics-{os.getppid()}"


def snapshot():
    return [dict(seconds=seconds, latency=latency, errors=errors, streams=counters.streams)
            for seconds, latency, errors in _window.copy()]


def worker_windows():
    now = time.monotonic()
    windows = {str(os.getpid()): snapshot()}
    for path in _shared.glob("*.json"):
        if path.stem in windows:
            continue
        try:
            stamp, samples = json.loads(path.read_bytes())
            if 0 <= now - stamp < 3:
                windows[path.stem] = samples
        except (OSError, ValueError):
            continue
    return [SimpleNamespace(source=pid, data=s) for pid, samples in windows.items() for s in samples]


async def publish_window():
    path = _shared / f"{os.getpid()}.json"
    tmp = path.with_suffix(".tmp")
    enabled = _shared.parent.is_dir()
    try:
        while True:
            await asyncio.sleep(1)
            _window.append((time.monotonic() - live.since, dict(live.latency), live.errors))
            live.reset()
            if enabled:
                try:
                    _shared.mkdir(mode=0o700, exist_ok=True)
                    tmp.write_text(json.dumps([time.monotonic(), snapshot()]), encoding="ascii")
                    tmp.replace(path)
                except OSError:
                    enabled = False
                    logger.warning("Không chia sẻ được mẫu trực tiếp giữa các worker.")
    finally:
        with suppress(OSError):
            path.unlink(missing_ok=True)
            tmp.unlink(missing_ok=True)


def store_sample(source, data):
    factory = get_worker_session_factory()
    with factory.begin() as db:
        now = center_local_now()
        db.add(MetricSample(at=now.replace(microsecond=0), source=source,
                            online=len(online(db, now)), data=data))


async def sample_loop():
    source = f"api-{os.getpid()}-{uuid4().hex[:8]}"
    while True:
        await asyncio.sleep(30)
        data = dict(seconds=round(time.monotonic() - counters.since, 2), latency=dict(counters.latency),
                    errors=counters.errors, streams=counters.streams)
        counters.reset()
        try:
            await asyncio.to_thread(store_sample, source, data)
        except Exception:
            logger.error("Không lưu được mẫu giám sát API.")


@asynccontextmanager
async def metrics_lifespan(app):
    task = asyncio.create_task(sample_loop())
    publisher = asyncio.create_task(publish_window())
    try:
        yield
    finally:
        task.cancel()
        publisher.cancel()
        with suppress(asyncio.CancelledError):
            await publisher
        with suppress(asyncio.CancelledError):
            await task


class ApiMetrics:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        started = time.monotonic()
        stream = False

        async def measure(message):
            nonlocal stream
            if message["type"] == "http.response.start":
                stream = any(k == b"content-type" and v.startswith(b"text/event-stream")
                             for k, v in message["headers"])
                if stream:
                    counters.streams += 1
                else:
                    elapsed = (time.monotonic() - started) * 1000
                    bucket = min(120000, round(elapsed / 5) * 5)
                    for target in (counters, live):
                        target.latency[bucket] += 1
                        target.errors += int(message["status"] >= 500)
            await send(message)
        try:
            await self.app(scope, receive, measure)
        finally:
            if stream:
                counters.streams -= 1
