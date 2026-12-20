"""Collect independent transfers for one destination before opening a DB session."""
import asyncio

from starlette.concurrency import run_in_threadpool


_waiting = {}


async def try_group(factory, handler, student_id, request, *destination):
    loop = asyncio.get_running_loop()
    key = loop, factory, handler, destination

    async def collect():
        try:
            await asyncio.sleep(0.04)
        finally:
            _waiting.pop(key, None)
        if len(requests) < 2:
            return {}
        return await run_in_threadpool(handler, factory, requests, *destination)

    group = _waiting.get(key)
    if group is None:
        requests = {}
        task = loop.create_task(collect())
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        _waiting[key] = requests, task
    else:
        requests, task = group
    if student_id in requests:
        # A repeated click must be validated independently against the committed state.
        await asyncio.shield(task)
        return None
    requests[student_id] = request
    return (await asyncio.shield(task)).get(student_id)
