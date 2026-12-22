import asyncio
from collections.abc import Callable
from dataclasses import dataclass

from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from app.core.work_metrics import run_group

TICKS = 30


@dataclass
class _PendingRead:
    task: asyncio.Task
    subscribers: int = 0
    topic: tuple | None = None
    wake: asyncio.Event | None = None


_pending: dict[tuple, _PendingRead] = {}
_reads: dict[tuple, tuple[set[int | tuple[int, ...]], asyncio.Task]] = {}


_writes = {}


async def grouped_write(factory, write: Callable, item):
    """Keep every request, including duplicates. The writer returns results in input order."""
    loop = asyncio.get_running_loop()
    key = loop, factory, write

    async def flush():
        try:
            await asyncio.sleep(0.018)
        finally:
            if _writes.get(key) is group:
                del _writes[key]
        results = await run_group(len(items), write, factory, items)
        if len(results) != len(items):
            raise RuntimeError("Missing write result")
        return results

    group = _writes.get(key)
    if group is None:
        items = []
        task = loop.create_task(flush())
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        group = _writes[key] = items, task
    else:
        items, task = group
    index = len(items)
    items.append(item)
    if len(items) == 32:
        del _writes[key]
    result = (await asyncio.shield(task))[index]
    if isinstance(result, Exception):
        raise result
    return result


async def read_for_user(factory, read: Callable, user_id: int | tuple[int, ...], *params):
    """Batch simultaneous GETs. No cached result, shared session or cross-user return value."""
    loop = asyncio.get_running_loop()
    key = loop, factory, read, params

    async def collect():
        try:
            await asyncio.sleep(0.025)
        finally:
            # A request arriving during SQL execution needs a new snapshot.
            _reads.pop(key, None)
        return await run_group(len(ids), read, factory, ids, *params)

    group = _reads.get(key)
    if group is None:
        ids = set()
        task = loop.create_task(collect())
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        _reads[key] = ids, task
    else:
        ids, task = group
    ids.add(user_id)
    return (await asyncio.shield(task)).get(user_id)


def notify_change(topic: tuple) -> None:
    """Wake only local subscribers. Polling still detects commits made by other workers."""
    loop = asyncio.get_running_loop()
    for (owner, _), pending in _pending.copy().items():
        if owner is loop and pending.topic == topic and pending.wake is not None:
            pending.wake.set()


async def shared_tick(key, read: Callable, interval: float, *, topic: tuple | None = None):
    """Subscribers waiting for the same update share one read, never a live DB session."""
    loop = asyncio.get_running_loop()
    group = loop, key

    async def poll():
        try:
            if wake is None:
                await asyncio.sleep(interval)
            else:
                # Merge nearby commits before refreshing a large roster.
                try:
                    async with asyncio.timeout(interval):
                        await wake.wait()
                        await asyncio.sleep(0.08)
                except TimeoutError:
                    pass
        finally:
            # A subscriber arriving after a write must never join a read already in flight.
            if _pending.get(group) is pending:
                del _pending[group]
        return await run_in_threadpool(read)

    pending = _pending.get(group)
    if pending is None:
        wake = asyncio.Event() if topic is not None else None
        task = loop.create_task(poll())
        pending = _pending[group] = _PendingRead(task, topic=topic, wake=wake)
        # If every tab closes, still observe exceptions from a final in-flight read.
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
    pending.subscribers += 1
    try:
        return await asyncio.shield(pending.task)
    finally:
        pending.subscribers -= 1
        # Only cancel during the batching delay. An active DB read owns its session until it exits.
        if not pending.subscribers and _pending.get(group) is pending:
            del _pending[group]
            pending.task.cancel()


def change_stream(key, read: Callable, unavailable: type[Exception], *, interval: float = 1):
    """Initial read runs in the sync route so permission errors retain their HTTP status."""
    initial, payload = read()

    async def events():
        previous = initial
        yield f"data: {payload}\n\n"
        for tick in range(1, TICKS + 1):
            try:
                previous, update = await shared_tick((key, previous), lambda state=previous: read(state), interval)
            except unavailable:
                yield "data: refresh\n\n"
                return
            if update is not None:
                yield f"data: {update}\n\n"
            elif tick % 10 == 0:
                yield ": keepalive\n\n"

    return event_stream(events())


def event_stream(events):
    return StreamingResponse(events, media_type="text/event-stream", headers={
        "Cache-Control": "no-store", "X-Accel-Buffering": "no",
    })
