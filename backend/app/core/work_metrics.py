"""Optional QA diagnostics. Log counts and durations, never SQL text or arguments."""
import os
from contextvars import ContextVar
from dataclasses import dataclass
from time import perf_counter

from sqlalchemy import event
from sqlalchemy.engine import Engine
from starlette.concurrency import run_in_threadpool

from app.core.logger import logger

ENABLED = os.getenv("VISION_WORK_METRICS") == "1"


@dataclass
class _Work:
    sql_count: int = 0
    sql_seconds: float = 0
    sql_start: float = 0
    checkouts: int = 0


_work: ContextVar[_Work | None] = ContextVar("work_metrics", default=None)


if ENABLED:
    @event.listens_for(Engine, "checkout")
    def _checkout(*args):
        current = _work.get()
        if current:
            current.checkouts += 1

    @event.listens_for(Engine, "before_cursor_execute")
    def _before(*args):
        current = _work.get()
        if current:
            current.sql_count += 1
            current.sql_start = perf_counter()

    @event.listens_for(Engine, "after_cursor_execute")
    def _after(*args):
        current = _work.get()
        if current:
            current.sql_seconds += perf_counter() - current.sql_start


async def run_group(size, operation, *args):
    if not ENABLED:
        return await run_in_threadpool(operation, *args)
    queued = perf_counter()

    def measured():
        start = perf_counter()
        current = _Work()
        token = _work.set(current)
        try:
            return operation(*args)
        finally:
            _work.reset(token)
            logger.info("work={} group={} queue_ms={:.2f} worker_ms={:.2f} checkouts={} sql={} sql_ms={:.2f}",
                        operation.__qualname__, size, (start - queued) * 1000, (perf_counter() - start) * 1000,
                        current.checkouts, current.sql_count, current.sql_seconds * 1000)

    return await run_in_threadpool(measured)
