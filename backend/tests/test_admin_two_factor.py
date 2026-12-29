"""Xác thực hai lớp của admin: bật, đăng nhập bằng mã, chặn dùng lại, mã khôi phục, tắt, phân quyền."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.enums.user_role import UserRole
from app.database.database import get_db, get_session_factory
from app.main import app
from app.models.admin import AuditEntry
from app.models.auth_session import AdminTotp, RefreshToken
from app.models.user import User
from app.modules.admin.two_factor import service as two_factor
from app.modules.auth.login import service as login_service

ADMIN, TEACHER = "0900000001", "0900000002"


@pytest.fixture
def env(sqlite_engine, monkeypatch):
    with Session(sqlite_engine) as db:
        db.add_all([
            User(id=1, full_name="Admin", phone_number=ADMIN, hashed_password="pw", role=UserRole.ADMIN,
                 must_change_password=False),
            User(id=2, full_name="GV", phone_number=TEACHER, hashed_password="pw", role=UserRole.TEACHER,
                 must_change_password=False),
        ])
        db.commit()
    for module in (login_service, two_factor):
        monkeypatch.setattr(module, "verify_password", lambda password, hashed: password == hashed)
    clock = {"now": 1_800_000_000}
    monkeypatch.setattr(two_factor.time, "time", lambda: clock["now"])
    monkeypatch.setattr(two_factor.TwoFactorService.__init__, "__defaults__", (None, lambda: clock["now"]))
    factory = sessionmaker(bind=sqlite_engine)

    def db_override():
        with factory() as db:
            yield db

    app.dependency_overrides[get_session_factory] = lambda: factory
    app.dependency_overrides[get_db] = db_override
    yield TestClient(app), clock, factory
    app.dependency_overrides.clear()


def login(client, phone=ADMIN, password="pw", **extra):
    return client.post("/login", json={"phone_number": phone, "password": password, "remember": True, **extra})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


def enable(client, clock):
    token = login(client).json()["access_token"]
    secret = client.post("/admin/two-factor/setup", json={"password": "pw"}, headers=bearer(token)).json()["secret"]
    result = client.post("/admin/two-factor/confirm", headers=bearer(token),
                         json={"code": two_factor.totp(secret, clock["now"] // 30)})
    assert result.status_code == 200, result.text
    clock["now"] += 60
    return secret, token, result.json()


def test_totp_matches_rfc_6238():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert [two_factor.totp(secret, t // 30) for t in (59, 1111111109, 20000000000)] == ["287082", "081804", "353130"]


def test_password_alone_works_until_setup_is_confirmed(env):
    client, _, _ = env
    token = login(client).json()["access_token"]
    assert client.post("/admin/two-factor/setup", json={"password": "sai"}, headers=bearer(token)).status_code == 400
    body = client.post("/admin/two-factor/setup", json={"password": "pw"}, headers=bearer(token)).json()
    assert body["qr"].startswith("data:image/svg+xml;base64,")
    assert login(client).status_code == 200


def test_enabled_admin_needs_a_fresh_code(env):
    client, clock, factory = env
    secret, old_token, confirmed = enable(client, clock)
    # Phiên mở trước khi bật bị thu hồi, phiên vừa bật vẫn dùng được.
    assert client.get("/me", headers=bearer(old_token)).status_code == 401
    assert client.get("/me", headers=bearer(confirmed["access_token"])).status_code == 200

    missing = login(client)
    assert (missing.status_code, missing.json()["detail"]["code"]) == (401, "OTP_REQUIRED")
    assert "access_token" not in missing.json()
    assert login(client, password="sai").json()["detail"] == "Mật khẩu hoặc số điện thoại không đúng"
    code = two_factor.totp(secret, clock["now"] // 30)
    assert login(client, otp=code).status_code == 200
    assert login(client, otp=code).json()["detail"]["code"] == "OTP_INVALID"
    with factory() as db:
        assert secret not in db.get(AdminTotp, 1).secret


def test_wrong_codes_share_the_login_cooldown(env):
    client, clock, factory = env
    secret, _, _ = enable(client, clock)
    for _ in range(10):
        assert login(client, otp="000000").status_code == 401
    with factory() as db:
        assert db.get(User, 1).failed_login_count == 10
    assert login(client, otp=two_factor.totp(secret, clock["now"] // 30)).status_code == 429


def test_recovery_code_works_once(env):
    client, clock, _ = env
    _, _, confirmed = enable(client, clock)
    codes = confirmed["recovery_codes"]
    assert len(set(codes)) == 8
    token = login(client, otp=codes[0].upper()).json()["access_token"]
    assert login(client, otp=codes[0]).status_code == 401
    assert client.get("/admin/two-factor", headers=bearer(token)).json() == {"enabled": True, "recovery_left": 7}


def test_disable_needs_password_and_code(env):
    client, clock, factory = env
    secret, _, confirmed = enable(client, clock)
    headers = bearer(confirmed["access_token"])
    code = two_factor.totp(secret, clock["now"] // 30)
    assert client.post("/admin/two-factor/setup", json={"password": "pw"}, headers=headers).status_code == 409
    for body in ({"password": "sai", "code": code}, {"password": "pw", "code": "000000"}):
        assert client.post("/admin/two-factor/disable", json=body, headers=headers).status_code == 400
    assert client.post("/admin/two-factor/disable", json={"password": "pw", "code": code}, headers=headers).status_code == 204
    assert login(client).status_code == 200
    with factory() as db:
        actions = db.scalars(select(AuditEntry.action).where(AuditEntry.action.like("%xác thực hai lớp%"))).all()
    assert actions == ["Bật xác thực hai lớp", "Tắt xác thực hai lớp"]


def test_other_roles_are_unaffected(env):
    client, _, factory = env
    token = login(client, phone=TEACHER).json()["access_token"]
    assert client.get("/admin/two-factor", headers=bearer(token)).status_code == 403
    assert client.post("/admin/two-factor/setup", json={"password": "pw"}, headers=bearer(token)).status_code == 403
    with factory() as db:
        assert db.scalars(select(AdminTotp)).all() == []


def test_enabling_revokes_other_remembered_sessions(env):
    client, clock, factory = env
    login(client)
    client.cookies.clear()
    enable(client, clock)
    with factory() as db:
        live = db.scalars(select(RefreshToken).where(RefreshToken.user_id == 1, RefreshToken.revoked_at.is_(None))).all()
        assert [row.access_version for row in live] == [1]
