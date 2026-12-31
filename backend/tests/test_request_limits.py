"""Một người hoặc một mạng không được làm nghẽn máy chủ của cả trung tâm."""
import asyncio

import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core import request_limits
from app.core.dependencies import LoginIdentity, get_login_identity
from app.core.enums.user_role import UserRole
from app.core.request_limits import MAX_BODY_BYTES, AttemptBudget, RequestLimits, client_network
from app.database.database import get_session_factory
from app.main import app
from app.modules.auth.change_password.exceptions import IncorrectCurrentPasswordError
from app.modules.auth.change_password.service import get_change_password_service
from app.modules.auth.login import router as login_router
from app.modules.auth.login.exceptions import UserNotFoundException
from app.modules.auth.login.router import get_auth_service


@pytest.fixture
def overrides(sqlite_engine):
    app.dependency_overrides[get_session_factory] = lambda: sessionmaker(bind=sqlite_engine)
    yield app.dependency_overrides
    app.dependency_overrides.clear()


def test_budget_refills_one_attempt_at_a_time():
    now = [0.0]
    budget = AttemptBudget(2, 10, clock=lambda: now[0])
    assert [budget.spend("a") for _ in range(3)] == [0, 0, 10]
    assert budget.wait("b") == 0
    now[0] = 10
    assert budget.spend("a") == 0
    assert budget.wait("a") == 10
    now[0] = 1000
    assert [budget.spend("a") for _ in range(3)] == [0, 0, 10]


def test_budget_forgets_oldest_keys():
    budget = AttemptBudget(1, 60, max_keys=2)
    for key in "abc":
        budget.spend(key)
    assert budget.wait("a") == 0 and budget.wait("c") > 0


@pytest.mark.parametrize(("host", "expected"), [
    ("203.0.113.9", "203.0.113.9"), ("2001:db8:1:2:3::4", "2001:db8:1:2::/64"), ("testclient", None),
])
def test_client_network(host, expected):
    assert client_network(Request({"type": "http", "client": (host, 1)})) == expected


def test_validation_error_never_echoes_what_was_sent(overrides):
    response = TestClient(app).post("/login", json={"phone_number": ["bi-mat"], "password": {"a": "bi-mat"}})
    assert response.status_code == 422
    assert "bi-mat" not in response.text
    assert {tuple(item["loc"]) for item in response.json()["detail"]} == {
        ("body", "phone_number"), ("body", "password"),
    }


@pytest.mark.parametrize("chunked", [False, True])
def test_oversized_body_is_refused(overrides, chunked):
    body = b"x" * (MAX_BODY_BYTES + 1)
    content = iter([body[:MAX_BODY_BYTES], body[MAX_BODY_BYTES:]]) if chunked else body
    response = TestClient(app).post("/login", content=content, headers={"content-type": "application/json"})
    assert response.status_code == 413


@pytest.mark.parametrize(("path", "status"), [
    ("/teacher/materials", 401), ("/teacher/materials/7/content", 401), ("/teacher/students/imports", 401),
    ("/teacher/exams/imports/source-files", 401), ("/student/practice/imports/source-files", 401),
    ("/login", 413), ("/teacher/materials/7", 413),
])
def test_only_upload_routes_accept_large_files(overrides, path, status):
    method = "PUT" if path.startswith("/teacher/materials/") else "POST"
    response = TestClient(app).request(method, path, files={"file": ("de.pdf", b"x" * (MAX_BODY_BYTES + 1))})
    assert response.status_code == status


class _UnknownPhone:
    calls = 0

    def login(self, _request):
        self.calls += 1
        raise UserNotFoundException()


def _login(client, phone="0911111111"):
    return client.post("/login", json={"phone_number": phone, "password": "x"})


def test_failures_from_one_network_do_not_block_others(overrides, monkeypatch):
    monkeypatch.setattr(login_router, "_network_failures", AttemptBudget(3, 60))
    service = _UnknownPhone()
    overrides[get_auth_service] = lambda: service
    attacker = TestClient(app, client=("203.0.113.9", 1))
    codes = [_login(attacker, f"09{number:08d}").status_code for number in range(5)]
    assert codes == [401, 401, 401, 429, 429]
    assert service.calls == 3
    assert int(_login(attacker).headers["Retry-After"]) > 0
    assert _login(TestClient(app, client=("203.0.113.10", 1))).status_code == 401


def test_one_phone_cannot_be_logged_in_endlessly(overrides, monkeypatch):
    monkeypatch.setattr(login_router, "_phone_attempts", AttemptBudget(2, 60))
    overrides[get_auth_service] = _UnknownPhone
    client = TestClient(app, client=("203.0.113.9", 1))
    assert [_login(client).status_code for _ in range(3)] == [401, 401, 429]
    assert _login(client, "0922222222").status_code == 401


def test_password_change_attempts_are_limited_per_account(overrides):
    class Service:
        def change_password(self, *_args, **_kwargs):
            raise IncorrectCurrentPasswordError()

    user = [1]
    overrides[get_change_password_service] = Service
    overrides[get_login_identity] = lambda: LoginIdentity(user[0], 0, UserRole.STUDENT, False)
    client = TestClient(app)
    codes = [client.put("/change-password", json={"new_password": "abcdefgh"}).status_code for _ in range(12)]
    assert codes == [400] * 10 + [429] * 2
    user[0] = 2
    assert client.put("/change-password", json={"new_password": "abcdefgh"}).status_code == 400


def test_streams_are_limited_per_account_and_released(monkeypatch):
    monkeypatch.setattr(request_limits, "MAX_STREAMS_PER_ACCOUNT", 2)

    async def scenario():
        gate = asyncio.Event()
        inner = FastAPI()

        @inner.get("/stream/{uid}")
        async def stream(uid: int, request: Request):
            request.state.audit_id = uid

            async def events():
                yield "data: 1\n\n"
                await gate.wait()

            return StreamingResponse(events(), media_type="text/event-stream")

        limits = RequestLimits(inner)
        started = asyncio.Queue()

        async def open_stream(uid):
            async def receive():
                await gate.wait()
                return {"type": "http.disconnect"}

            async def send(message):
                if message["type"] == "http.response.start":
                    await started.put(message["status"])

            await limits({"type": "http", "asgi": {"version": "3.0", "spec_version": "2.3"}, "method": "GET",
                          "path": f"/stream/{uid}", "raw_path": b"", "query_string": b"", "headers": [],
                          "http_version": "1.1", "scheme": "http", "server": ("test", 80), "root_path": ""},
                         receive, send)

        tasks, codes = [], []
        for uid in (1, 1, 1, 2):
            tasks.append(asyncio.create_task(open_stream(uid)))
            codes.append(await asyncio.wait_for(started.get(), 5))
        gate.set()
        await asyncio.gather(*tasks)
        return codes, limits.streams

    codes, left = asyncio.run(scenario())
    assert codes == [200, 200, 429, 200]
    assert not left


def test_full_login_queue_keeps_room_for_other_networks(monkeypatch):
    monkeypatch.setattr(login_router, "MAX_CONCURRENT_LOGINS", 1)
    monkeypatch.setattr(login_router, "MAX_QUEUED_LOGINS", 3)

    async def scenario():
        gate = asyncio.Event()

        async def attempt(host):
            request = Request({"type": "http", "headers": [], "client": (host, 1)})
            try:
                async with login_router._login_slot(request):
                    await gate.wait()
                    return "vào"
            except HTTPException as error:
                return error.status_code

        # Một lượt đang chạy, ba lượt chờ: hàng đầy với mạng này nhưng mạng khác vẫn xếp hàng được.
        flood = [asyncio.create_task(attempt("203.0.113.9")) for _ in range(6)]
        await asyncio.sleep(0.05)
        others = [asyncio.create_task(attempt("203.0.113.10")) for _ in range(3)]
        await asyncio.sleep(0.05)
        gate.set()
        return await asyncio.gather(*flood), await asyncio.gather(*others)

    flood, others = asyncio.run(scenario())
    assert flood == ["vào"] * 4 + [503] * 2
    assert others == ["vào"] * 2 + [503]
    assert not login_router._waiting_by_network
