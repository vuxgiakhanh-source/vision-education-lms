import asyncio

from app.core.logger import logger, trace_id
from app.core.request_log import RequestLog


def test_stream_interruption_and_concurrent_request_ids():
    async def stream(scope, receive, send):
        key = trace_id.get()
        await send({"type": "http.response.start", "status": 200,
                    "headers": [(b"content-type", b"text/event-stream")]})
        await asyncio.sleep(0)
        assert key == trace_id.get()
        await receive()
        await send({"type": "http.response.body", "body": b""})

    async def call():
        async def receive():
            return {"type": "http.disconnect"}

        messages = []

        async def send(message):
            messages.append(message)

        await RequestLog(stream)({"type": "http", "method": "GET"}, receive, send)
        assert trace_id.get() is None
        return dict(messages[0]["headers"])[b"x-request-id"].decode()

    async def many():
        return await asyncio.gather(*(call() for _ in range(12)))

    records = []
    sink = logger.add(lambda msg: records.append(msg.record))
    try:
        keys = asyncio.run(many())
    finally:
        logger.remove(sink)
    assert len(set(keys)) == 12
    assert set(keys) == {r["extra"]["trace"] for r in records}
    assert all("result=disconnect" in r["message"] and "sse=True" in r["message"] for r in records)
