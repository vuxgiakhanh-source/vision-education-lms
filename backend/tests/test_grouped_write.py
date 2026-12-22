import asyncio

from app.core.realtime import grouped_write


def test_keep_order_and_duplicates_when_a_client_disconnects():
    calls = []

    def write(factory, items):
        calls.append((factory, list(items)))
        return [ValueError("bad") if value == -1 else value for value in items]

    async def run():
        values = [2, 2, -1, *range(40)]
        jobs = [asyncio.create_task(grouped_write("db", write, value)) for value in values]
        other = asyncio.create_task(grouped_write("other", write, 9))
        await asyncio.sleep(0)
        jobs[0].cancel()
        results = await asyncio.gather(*jobs, return_exceptions=True)
        assert isinstance(results[0], asyncio.CancelledError)
        assert results[1] == 2 and isinstance(results[2], ValueError)
        assert results[3:] == values[3:]
        assert await other == 9
        assert ("other", [9]) in calls
        assert ("db", values[:32]) in calls and ("db", values[32:]) in calls
        assert len(calls) == 3

    asyncio.run(run())
