"""Phiên "Ghi nhớ đăng nhập": cấp, làm mới xoay vòng, phát hiện dùng lại, đăng xuất, khóa tài khoản, đổi mật khẩu."""

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.enums.user_role import UserRole
from app.database.database import get_db, get_session_factory
from app.main import app
from app.models.auth_session import RefreshToken
from app.models.user import User
from app.modules.auth.change_password import service as change_password_service
from app.modules.auth.login import service as login_service
from app.modules.auth.session.repository import SessionRepository
from app.modules.auth.session.router import (
    REFRESH_COOKIE,
    get_session_service,
    get_session_starter,
)
from app.modules.auth.session.service import SessionService

T0 = datetime(2026, 11, 26, 8, 0, 0)
STUDENT, TEACHER = "0911111111", "0922222222"


@pytest.fixture
def env(sqlite_engine, monkeypatch):
    with Session(sqlite_engine) as db:
        db.add_all([
            User(id=1, full_name="HS", phone_number=STUDENT, hashed_password="pw", role=UserRole.STUDENT,
                 must_change_password=False),
            User(id=2, full_name="GV", phone_number=TEACHER, hashed_password="pw", role=UserRole.TEACHER,
                 must_change_password=False),
        ])
        db.commit()
    # bcrypt thật chậm và cần chuỗi băm thật: thay bằng so sánh chuỗi.
    monkeypatch.setattr(login_service, "verify_password", lambda password, hashed: password == hashed)
    monkeypatch.setattr(change_password_service, "verify_password", lambda password, hashed: password == hashed)
    monkeypatch.setattr(change_password_service, "hash_password", lambda password: password)
    factory = sessionmaker(bind=sqlite_engine)
    clock = {"now": T0}

    def db_override():
        with factory() as db:
            yield db

    def sessions_override():
        with factory() as db:
            yield SessionService(SessionRepository(db), now_fn=lambda: clock["now"])

    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_db] = db_override
    app.dependency_overrides[get_session_service] = sessions_override
    monkeypatch.setattr(change_password_service, "SessionService",
                        lambda repo: SessionService(repo, now_fn=lambda: clock["now"]))

    def start_override(user_id, role, access_version):
        with factory() as db:
            return SessionService(SessionRepository(db), now_fn=lambda: clock["now"]).start(user_id, role, access_version)

    async def starter_override():
        return start_override

    app.dependency_overrides[get_session_starter] = starter_override
    client = TestClient(app)
    yield client, clock, factory
    app.dependency_overrides.clear()


def login(client, phone=STUDENT, remember=True):
    return client.post("/login", json={"phone_number": phone, "password": "pw", "remember": remember})


def refresh(client, token=None):
    if token is not None:
        client.cookies.set(REFRESH_COOKIE, token)
    return client.post("/auth/refresh")


def test_cleanup_keeps_live_families_and_defaults_to_preserving_audit(env):
    from scripts.sweep_attempts import cleanup_history
    from app.models.admin import AuditEntry

    client, clock, factory = env
    assert login(client).status_code == 200
    assert refresh(client).status_code == 200
    now = clock["now"]
    with factory.begin() as db:
        db.add(AuditEntry(at=now, action="test", area="test", target="test", status=200, changes={}))
    assert cleanup_history(factory, now) == (0, 0)
    assert cleanup_history(factory, now + timedelta(days=9), batch=1) == (1, 0)
    assert cleanup_history(factory, now + timedelta(days=9)) == (1, 0)
    with factory() as db:
        assert db.query(AuditEntry).count() > 0
    assert cleanup_history(factory, now + timedelta(days=400), audit_days=365)[1] >= 1
    assert cleanup_history(factory, now + timedelta(days=400), audit_days=365) == (0, 0)


def test_remember_uses_only_injected_database(env, monkeypatch):
    client, _, factory = env
    # Exercise the real session starter and refresh/logout dependencies.
    for dependency in (get_session_starter, get_session_service, get_db):
        app.dependency_overrides.pop(dependency)

    def reject_default():
        pytest.fail("Login bypassed the injected session factory")

    monkeypatch.setattr("app.database.database.SessionLocal", reject_default)
    assert login(client).status_code == 200
    first = client.cookies[REFRESH_COOKIE]
    with factory() as db:
        assert db.scalars(select(RefreshToken)).one().user_id == 1
    assert refresh(client).status_code == 200
    assert client.cookies[REFRESH_COOKIE] != first
    assert client.post("/auth/logout").is_success
    assert refresh(client).status_code == 401


def test_without_remember_no_long_session(env):
    client, _, factory = env
    assert login(client, remember=False).status_code == 200
    assert REFRESH_COOKIE not in client.cookies
    with factory() as db:
        assert db.scalars(select(RefreshToken)).all() == []
    assert refresh(client).status_code == 401


def test_student_session_lasts_seven_days_and_teacher_twelve_hours(env):
    client, _, _ = env
    student = login(client)
    assert "Max-Age=604800" in student.headers["set-cookie"] and "HttpOnly" in student.headers["set-cookie"]
    client.cookies.clear()
    teacher = login(client, phone=TEACHER)
    assert "Max-Age=43200" in teacher.headers["set-cookie"]


def test_refresh_rotates_and_issues_access_token_without_password(env):
    client, clock, _ = env
    login(client)
    first = client.cookies[REFRESH_COOKIE]
    clock["now"] = T0 + timedelta(hours=3)
    response = refresh(client)
    assert response.status_code == 200 and response.json()["access_token"] and response.json()["role"] == "student"
    second = client.cookies[REFRESH_COOKIE]
    assert second != first
    # Hạn phiên tính từ lúc đăng nhập, không kéo dài khi làm mới.
    assert "Max-Age=594000" in response.headers["set-cookie"]


def test_two_tabs_refreshing_together_both_succeed(env):
    client, clock, _ = env
    login(client)
    old = client.cookies[REFRESH_COOKIE]
    assert refresh(client).status_code == 200
    clock["now"] = T0 + timedelta(seconds=10)
    late_tab = refresh(client, old)
    assert late_tab.status_code == 200 and "set-cookie" not in late_tab.headers


def test_reusing_a_rotated_token_later_revokes_the_whole_session(env):
    client, clock, _ = env
    login(client)
    stolen = client.cookies[REFRESH_COOKIE]
    assert refresh(client).status_code == 200
    current = client.cookies[REFRESH_COOKIE]
    clock["now"] = T0 + timedelta(minutes=5)
    assert refresh(client, stolen).status_code == 401
    assert refresh(client, current).status_code == 401  # cả họ phiên đã bị thu hồi


def test_session_expires_after_seven_days(env):
    client, clock, _ = env
    login(client)
    clock["now"] = T0 + timedelta(days=7, seconds=1)
    response = refresh(client)
    assert response.status_code == 401 and f'{REFRESH_COOKIE}=""' in response.headers["set-cookie"]


def test_logout_ends_the_session(env):
    client, _, _ = env
    access = login(client).json()["access_token"]
    token = client.cookies[REFRESH_COOKIE]
    assert client.post("/auth/logout").status_code == 204
    assert REFRESH_COOKIE not in client.cookies
    # Logging out revokes the remembered family, not other access tokens of this user.
    assert client.get("/me", headers={"Authorization": "Bearer " + access}).status_code == 200
    assert refresh(client, token).status_code == 401


def test_logout_disables_grace_for_already_rotated_token(env):
    client, _, _ = env
    login(client)
    rotated = client.cookies[REFRESH_COOKIE]
    assert refresh(client).status_code == 200
    assert client.post("/auth/logout").status_code == 204
    assert refresh(client, rotated).status_code == 401


def test_regular_password_change_requires_current_password(env):
    client, _, _ = env
    access = login(client).json()["access_token"]
    headers = {"Authorization": f"Bearer {access}"}
    for current in (None, "incorrect"):
        response = client.put("/change-password", json={
            "new_password": "mat-khau-moi-2026", "current_password": current,
        }, headers=headers)
        assert response.status_code == 400
    assert client.get("/me", headers=headers).status_code == 200
    assert refresh(client).status_code == 200


def test_locked_account_cannot_refresh(env):
    client, _, factory = env
    login(client)
    with factory() as db:
        db.get(User, 1).is_active = False
        db.commit()
    response = refresh(client)
    assert response.status_code == 403 and response.json()["detail"]["code"] == "ACCOUNT_LOCKED"


@pytest.mark.parametrize("first_change", [False, True])
def test_password_change_replaces_access_even_without_remember(env, first_change):
    client, _, factory = env
    with factory.begin() as db:
        db.get(User, 1).must_change_password = first_change
    other = TestClient(app)
    old = login(other, remember=False).json()["access_token"]
    authorization = {"Authorization": "Bearer " + login(client, remember=False).json()["access_token"]}
    body = {"new_password": "mat-khau-moi-2026"}
    if not first_change:
        body["current_password"] = "pw"
    response = client.put("/change-password", json=body, headers=authorization)
    assert response.status_code == 200
    assert other.get("/me", headers={"Authorization": "Bearer " + old}).status_code == 401
    assert client.get("/me", headers=authorization).status_code == 401
    fresh = {"Authorization": "Bearer " + response.json()["access_token"]}
    profile = client.get("/me", headers=fresh)
    assert profile.status_code == 200 and not profile.json()["must_change_password"]
    assert REFRESH_COOKIE not in client.cookies
    assert refresh(client).status_code == 401


@pytest.mark.parametrize("scenario", ["expired", "revoked", "rotated", "different_user"])
def test_change_does_not_restore_invalid_or_unrelated_cookie(env, scenario):
    client, clock, _ = env
    access = login(client).json()["access_token"]
    cookie = client.cookies[REFRESH_COOKIE]
    if scenario == "expired":
        clock["now"] += timedelta(days=8)
    elif scenario == "revoked":
        assert client.post("/auth/logout").status_code == 204
    elif scenario == "rotated":
        assert refresh(client).status_code == 200
    else:
        assert login(client, phone=TEACHER).status_code == 200
        cookie = client.cookies[REFRESH_COOKIE]
    client.cookies.clear()
    client.cookies.set(REFRESH_COOKIE, cookie)
    result = client.put("/change-password", headers={"Authorization": "Bearer " + access},
                        json={"current_password": "pw", "new_password": "mat-khau-moi-2026"})
    assert result.status_code == 200 and "set-cookie" not in result.headers
    assert client.get("/me", headers={"Authorization": "Bearer " + result.json()["access_token"]}).json()["id"] == 1
    if scenario == "different_user":
        assert refresh(client).json()["role"] == "teacher"
    else:
        assert refresh(client).status_code == 401


def test_password_change_keeps_this_device_and_ends_other_devices(env):
    client, clock, _ = env
    other = TestClient(app)
    other_access = login(other).json()["access_token"]
    other_rotated = other.cookies[REFRESH_COOKIE]
    assert refresh(other).status_code == 200
    other_token = other.cookies[REFRESH_COOKIE]
    access = login(client).json()["access_token"]
    original = client.cookies[REFRESH_COOKIE]
    clock["now"] += timedelta(hours=2)
    response = client.put(
        "/change-password", json={"new_password": "mat-khau-moi-2026", "current_password": "pw"}, headers={"Authorization": f"Bearer {access}"},
    )
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert "Max-Age=597600" in response.headers["set-cookie"]
    assert "HttpOnly" in response.headers["set-cookie"]
    assert client.cookies[REFRESH_COOKIE] != original
    assert other.get("/me", headers={"Authorization": "Bearer " + other_access}).status_code == 401
    assert refresh(TestClient(app), original).status_code == 401
    assert refresh(client).status_code == 200
    assert refresh(other, other_token).status_code == 401
    assert refresh(other, other_rotated).status_code == 401
