from datetime import timedelta

import pytest
from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.admin import AuditEntry
from app.models.student import Student
from app.models.user import User
from app.modules.admin.monitor.repository import sample_system
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from tuition import billable_lesson


def auth(uid):
    token = create_access_token({"id": uid}, timedelta(minutes=10))
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def admin(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        for uid, role in enumerate([UserRole.ADMIN, UserRole.TEACHER, UserRole.TEACHING_ASSISTANT, UserRole.STUDENT], 1):
            db.add(User(id=uid, full_name=role.value, phone_number=f"090000000{uid}", hashed_password="private",
                        must_change_password=False, role=role))
        db.add(Student(user_id=4, grade=12))
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    yield TestClient(app, headers=auth(1)), factory


def test_receipt_date_must_be_searchable(admin):
    from uuid import uuid4

    client, factory = admin
    with factory.begin() as db:
        billable_lesson(db, 2, 4, "2026-12-01", 50000)
    payment = {"amount": 10000, "method": "cash", "client_key": str(uuid4()),
               "student_id": 4, "period": "2026-12-01", "expected": 50000, "previous_paid": 0}
    for day, expected in [("1999-12-31", 422), ("2000-01-01", 204)]:
        response = client.post("/teacher/finance/attendance/receipts", headers=auth(2), json={**payment, "received_on": day})
        assert response.status_code == expected, response.text


def test_assistant_dashboard_excludes_finance(admin):
    client, _ = admin
    for uid, unpaid in ((2, 0), (3, None)):
        response = client.get("/teacher/dashboard/tasks", headers=auth(uid))
        assert response.status_code == 200
        assert response.json()["unpaid"] == unpaid
    assert client.get("/teacher/dashboard/tasks", headers=auth(4)).status_code == 403
    params = {"period": "2026-12-01", "received_period": "2026-12-01"}
    assert client.get("/teacher/finance", params=params, headers=auth(2)).status_code == 200
    assert client.get("/teacher/finance", params=params, headers=auth(3)).status_code == 403
    charges = "/teacher/finance/charges"
    receipt = "45a3f617-3fb0-4727-b4ea-f4fe9c0d8929"
    payment = {"amount": 50000, "received_on": "2026-12-01", "method": "cash", "client_key": receipt,
               "student_id": 4, "period": "2026-12-01", "expected": 50000, "previous_paid": 0}
    assert client.post("/teacher/finance/attendance/receipts", headers=auth(3), json=payment).status_code == 403
    assert client.put(f"{charges}/1/receipts/{receipt}/cancel", headers=auth(3),
                      json={"reason": "Nhập nhầm"}).status_code == 403


def test_only_admin_can_read_and_export_journal(admin):
    from app.core.activity import record

    client, factory = admin
    with factory.begin() as db:
        for area in ("Lớp học", "Tài chính", "Cấu hình", "Quản trị"):
            record(db, 2, "teacher", area, "Sửa", "10A", 200, "127.0.0.1", {"a": [1, 2]})
        record(db, 3, "teaching_assistant", "Lớp học", "Sửa", "10B", 200, None)

    today = center_local_now().date().isoformat()
    params = {"start": today, "end": today, "action": "Sửa"}
    assert client.get("/admin/journal", params={**params, "actor": 2}).json()["total"] == 4
    export = {"start": today, "end": today, "rows": 1}
    for uid in (2, 3, 4):
        assert client.get("/teacher/journal", headers=auth(uid), params=params).status_code == 404
        assert client.post("/teacher/journal/export", headers=auth(uid), params=export).status_code == 404
        assert client.get("/admin/journal", headers=auth(uid), params=params).status_code == 403
        assert client.post("/admin/journal/export", headers=auth(uid), params=export).status_code == 403
    assert client.get("/admin/journal", params={**params, "actor": 3}).json()["total"] == 1
    newest = client.get("/admin/journal", params=params).json()
    with factory.begin() as db:
        record(db, 2, "teacher", "Lớp học", "Sửa", "10A", 200, "127.0.0.1")
    assert client.get("/admin/journal", params=params).json()["total"] == newest["total"] + 1
    fixed = client.get("/admin/journal", params={**params, "through": newest["items"][0]["id"]}).json()
    assert (fixed["total"], fixed["items"]) == (newest["total"], newest["items"])


def test_admin_change_stream_scopes(admin, tmp_path, monkeypatch):
    import json

    from app.core import changes

    client, _ = admin
    monkeypatch.setattr(changes, "_directory", lambda: tmp_path)
    monkeypatch.setattr(changes, "CHECKS", 1)

    def snapshot(uid):
        response = client.get("/changes/stream", headers=auth(uid))
        assert response.status_code == 200
        return json.loads(response.text.splitlines()[0].removeprefix("data: "))

    before = snapshot(1)
    assert set(before) == {"admin_access", "directory", "admin_sessions", "admin_operations", "admin_journal"}
    for uid in (2, 3, 4):
        assert {k for k in snapshot(uid) if k.startswith("admin_")} == ({"admin_access"} if uid != 4 else set())
    from app.core.activity import record
    _, factory = admin
    with factory.begin() as db:
        record(db, 2, "teacher", "Lớp học", "Sửa", "Lớp", 200, None)
    assert "journal" not in snapshot(2)
    assert "journal" not in snapshot(3)
    assert "journal" not in snapshot(4)
    before = snapshot(1)
    body = client.get("/admin/settings").json()
    assert client.put("/admin/settings", json=body).status_code == 200
    after = snapshot(1)
    assert after["admin_access"] != before["admin_access"]
    assert after["admin_journal"] != before["admin_journal"]


def test_linux_server_capacity(monkeypatch):
    from pathlib import Path

    from app.modules.admin.monitor.repository import host

    files = {"meminfo": "MemTotal: 8192 kB\nMemAvailable: 2048 kB",
             "stat": "cpu 1 2 3 4 5 6 7 8\ncpu0 1\ncpu1 2\nintr 4"}
    monkeypatch.setattr(Path, "read_text", lambda path: files[path.name])
    data = host()
    assert (data["vcpus"], data["memory_total"], data["memory_used"], data["memory"]) == (
        2, 8192 * 1024, 6144 * 1024, 75)
    files["meminfo"] = ""
    assert host()["vcpus"] == 2 and host()["memory"] is None


def test_live_admin_only_and_gaps(admin, tmp_path, monkeypatch):
    from app.modules.admin.online.repository import snapshot
    from app.modules.admin.operations import repository
    from app.modules.admin.repository import AdminRepository
    from app.modules.admin.schemas import Pulse

    client, factory = admin
    for uid in (2, 3, 4):
        for endpoint in ("operations", "online/stream"):
            assert client.get("/admin/" + endpoint, headers=auth(uid)).status_code == 403
    monkeypatch.setattr(repository, "REPORT", tmp_path / "report.json")
    assert client.get("/admin/operations").json()["report"] is None
    repository.REPORT.write_text("invalid")
    assert client.get("/admin/operations").json()["report"] is None
    now = center_local_now().replace(hour=0, minute=1, second=0)
    pulse = Pulse(area="materials", view=True)
    with factory.begin() as db:
        repo = AdminRepository(db)
        for seconds in (121, 61, 0, 0):
            repo.pulse(4, pulse, now - timedelta(seconds=seconds), "Mobile iPhone Safari", "127.0.0.1")
            db.flush()
        data = snapshot(repo, now)
        assert len(data["users"]) == 1
        user = data["users"][0]
        assert user["device"] == "phone" and user["area"] == "materials" and user["seconds"] == 0
        assert len(user["gaps"]) == 1
        assert sum(data["arrivals"]) == 2 and sum(data["departures"]) == 1
        assert not snapshot(repo, now + timedelta(seconds=61))["users"]


def test_pulse_limits_and_repeated_tabs(admin):
    from app.models.admin import Activity, PresenceWindow
    from app.modules.admin.repository import AdminRepository
    from app.modules.admin.schemas import Pulse

    client, factory = admin
    body = client.get("/admin/settings").json()
    body["data"].update(exam_mb=7, material_mb=12)
    assert client.put("/admin/settings", json=body).status_code == 200
    result = client.post("/activity/pulse", headers=auth(2), json={"area": "other"}).json()
    assert (result["exam_mb"], result["material_mb"]) == (7, 12)
    now = center_local_now()
    with factory.begin() as db:
        event = (4, Pulse(area="materials", view=True), now, "Android", None)
        AdminRepository(db).pulses([event, event])
    with factory() as db:
        assert db.get(Activity, (now.date(), 4)).materials == 2
        assert db.scalars(select(PresenceWindow).where(PresenceWindow.uid == 4)).one().device == "tablet"


def test_admin_scope_and_no_self_elevation(admin):
    client, _ = admin
    assert client.get("/admin/settings/defaults").json()["assistant_rights"]["manage"] is True
    assert client.get("/admin/settings/defaults", headers=auth(2)).status_code == 403
    for path in ["access", "overview", "accounts", "monitor", "settings"]:
        assert client.get("/admin/" + path, headers=auth(4)).status_code == 403
    for uid in [2, 3]:
        assert client.get("/admin/monitor/stream", headers=auth(uid)).status_code == 403
        assert client.get("/admin/settings", headers=auth(uid)).status_code == 403
        assert client.get("/admin/monitor", headers=auth(uid)).status_code == 403
        for path in ("access", "overview", "overview/stream", "accounts", "journal", "operations", "online/stream"):
            assert client.get("/admin/" + path, headers=auth(uid)).status_code == 403
        assert client.post("/admin/accounts/4", headers=auth(uid), json={"action": "lock", "version": 0}).status_code == 403
    for uid in (2, 3):
        account = client.get("/teacher/students/4/account", headers=auth(uid))
        assert account.status_code == 200 and account.json()["full_name"]
        assert client.get("/teacher/students/1/account", headers=auth(uid)).status_code == 404
        assert client.post("/teacher/students/2/account/reset-password", headers=auth(uid)).status_code == 404
    for uid in [1, 2, 3]:
        assert client.post("/admin/accounts/1", headers=auth(uid), json={"action":"lock","version":0}).status_code == 403
    assert client.post("/admin/accounts", json={"role":"admin","name":"New","phone":"0999999999"}).status_code == 422


def test_admin_settings_version_and_delegation(admin):
    client, _ = admin
    body = client.get("/admin/settings").json()
    body["data"]["teacher_rights"]["journal"] = True
    body["data"]["assistant_rights"] = {"accounts": False, "manage": False, "journal": True}
    assert client.put("/admin/settings", json=body).status_code == 200
    assert client.get("/admin/accounts", headers=auth(3)).status_code == 403
    assert client.get("/teacher/access", headers=auth(3)).json() == {"accounts": False, "journal": False}
    assert client.get("/teacher/access", headers=auth(2)).json() == {"accounts": True, "journal": False}
    assert client.get("/teacher/access", headers=auth(4)).status_code == 403
    assert client.get("/teacher/students/4/account", headers=auth(3)).status_code == 403
    assert client.post("/teacher/students/4/account/reset-password", headers=auth(3)).status_code == 403
    body = client.get("/admin/settings").json()
    body["data"]["assistant_rights"] = {"accounts": True, "manage": True, "journal": True}
    assert client.put("/admin/settings", json=body, headers=auth(3)).status_code == 403
    assert client.put("/admin/settings", json=body).status_code == 200
    assert client.put("/admin/settings", json=body).status_code == 409
    assert client.get("/admin/accounts", headers=auth(3)).status_code == 403
    assert client.get("/teacher/students/4/account", headers=auth(3)).status_code == 200
    change = {"action":"lock","version":0}
    assert client.post("/admin/accounts/2", headers=auth(3), json=change).status_code == 403
    assert client.put("/teacher/students/4/account/active", headers=auth(3), json={"is_active": False}).status_code == 200
    assert client.post("/admin/accounts/4", json=change).status_code == 409
    assert client.get("/me", headers=auth(4)).status_code == 403
    assert client.get("/teacher/students/4/account", headers=auth(3)).json()["is_active"] is False
    assert client.put("/teacher/students/4/account/active", headers=auth(2), json={"is_active": True}).status_code == 200


def test_account_support_names_the_student_and_the_change_in_the_journal(admin):
    client, _ = admin
    account = "/teacher/students/4/account"
    phone = client.get(account, headers=auth(2)).json()["phone_number"]
    for active in (False, False, True):  # Bấm lặp khi đã khóa không sinh thêm dòng nhật ký.
        assert client.put(account + "/active", headers=auth(2), json={"is_active": active}).status_code == 200
    assert client.put(account + "/phone", headers=auth(2), json={"phone_number": "0977000999"}).status_code == 200
    assert client.post(account + "/reset-password", headers=auth(2)).status_code == 200
    today = center_local_now().date().isoformat()
    rows = client.get("/admin/journal", params={"start": today, "end": today, "actor": 2}).json()["items"]
    assert [(row["action"], row["changes"]) for row in reversed(rows)] == [
        ("Khóa", {"Cho phép đăng nhập": [True, False]}), ("Mở khóa", {"Cho phép đăng nhập": [False, True]}),
        ("Sửa số đăng nhập", {"Điện thoại": [phone, "0977000999"]}), ("Đặt lại mật khẩu", {}),
    ]
    assert all(row["area"] == "Tài khoản" and row["target"].startswith("#4 · ") for row in rows)


@pytest.mark.parametrize("revoke", ["settings", "password", "session"])
def test_support_rechecks_access_after_hashing(admin, monkeypatch, revoke):
    client, factory = admin

    def revoke_during_hash(password):
        if revoke == "settings":
            body = client.get("/admin/settings").json()
            body["data"]["assistant_rights"]["manage"] = False
            assert client.put("/admin/settings", json=body).status_code == 200
        else:
            with factory.begin() as db:
                actor = db.get(User, 3)
                if revoke == "password":
                    actor.must_change_password = True
                else:
                    actor.access_version += 1
        return "unused"

    monkeypatch.setattr("app.modules.students.teacher.accounts.service.hash_password", revoke_during_hash)
    assert client.post("/teacher/students/4/account/reset-password", headers=auth(3)).status_code == 403
    with factory() as db:
        student = db.get(User, 4)
        assert student.hashed_password == "private" and student.access_version == 0


def test_teacher_account_support_can_be_read_only_without_admin_access(admin):
    client, _ = admin
    settings = client.get("/admin/settings").json()
    settings["data"]["teacher_rights"] = {"accounts": True, "manage": False, "journal": False}
    assert client.put("/admin/settings", json=settings).status_code == 200
    assert client.get("/teacher/students/4/account", headers=auth(2)).json()["can_manage"] is False
    assert client.put("/teacher/students/4/account/active", headers=auth(2), json={"is_active": False}).status_code == 403
    today = center_local_now().date().isoformat()
    params = {"start": today, "end": today}
    assert client.get("/admin/journal", headers=auth(2), params=params).status_code == 403
    assert client.get("/admin/accounts", headers=auth(2)).status_code == 403


def test_login_alert_per_account_and_history(admin, monkeypatch):
    from app.modules.admin.monitor import repository

    client, factory = admin
    now = center_local_now().replace(microsecond=0)
    monkeypatch.setattr(repository, "center_local_now", lambda: now)

    def log(target, count, status=401, at=now):
        with factory.begin() as db:
            db.add_all(AuditEntry(at=at, area="Tài khoản", action="Đăng nhập", target=target,
                                  status=status, ip="192.0.2.1", changes={}) for _ in range(count))

    def messages(result, key="alerts"):
        return [a["message"] for a in result[key] if a["message"].startswith("Tài khoản #")]

    log("Tài khoản #2", 9)
    log("Tài khoản #20", 1)
    log("Tài khoản #3", 9)
    log("/login", 12)
    log("Tài khoản #2", 1, status=429)
    log("Tài khoản #2", 1, at=now - timedelta(minutes=10))
    sample_system(factory, True)
    assert not messages(client.get("/admin/monitor").json())

    now += timedelta(seconds=30)
    log("Tài khoản #2", 1, at=now)
    sample_system(factory, True)
    alerts = messages(client.get("/admin/overview").json())
    assert len(alerts) == 1 and alerts[0].startswith("Tài khoản #2 ")
    entries = client.get("/admin/journal", params={
        "start": (now - timedelta(days=1)).date(), "end": now.date(), "action": "Đăng nhập",
        "query": "Tài khoản #2", "result": "failed",
    }).json()["items"]
    assert entries and {entry["target"] for entry in entries} == {"Tài khoản #2"}
    for uid in (2, 3, 4):
        assert client.get("/admin/monitor", headers=auth(uid)).status_code == 403

    now += timedelta(seconds=30)
    log("Tài khoản #2", 1, at=now)
    sample_system(factory, True)
    result = client.get("/admin/monitor").json()
    assert messages(result) == messages(result, "history") == alerts

    now += timedelta(minutes=9)
    sample_system(factory, True)
    result = client.get("/admin/monitor").json()
    assert not messages(result)
    assert messages(result, "history") == alerts


def test_admin_presence_and_monitor(admin, monkeypatch):
    client, factory = admin
    assert client.get("/admin/monitor/stream", headers=auth(4)).status_code == 403
    for _ in range(2):
        assert client.post("/activity/pulse", headers=auth(4), json={"area": "materials", "view": True}).status_code == 200
    result = client.get("/admin/overview").json()
    assert result["activity"] == [1, 2, 0, 2]
    assert result["active_roles"] == result["by_role"] == {"student": 1}
    assert result["points"][-1][1] == 1
    assert client.get("/admin/overview?chart=30").json()["points"][-1][1] == 1
    assert result["online"] == 1 and result["groups"] == {"materials": 1}
    sample_system(factory, False)
    assert client.get("/admin/monitor").json()["alerts"]
    # Sweeper dừng: quá ngưỡng cài đặt (mặc định 180 giây) không có mẫu mới thì quản trị thấy cảnh báo.
    from app.modules.admin.monitor import repository as monitor_repository
    later = center_local_now() + timedelta(seconds=181)
    monkeypatch.setattr(monitor_repository, "center_local_now", lambda: later)
    stale = client.get("/admin/monitor").json()
    assert "Mất tín hiệu từ Sweeper" in [alert["message"] for alert in stale["alerts"]]
    assert stale["data"]["sweeper"] is False
    assert client.post("/activity/pulse", headers=auth(4), json={"area": "exams"}).status_code == 422


def test_monitor_live_window_excludes_stale_workers(tmp_path, monkeypatch):
    import json
    import time

    from app.core import admin_metrics
    from app.modules.admin.monitor.repository import live_sample

    monkeypatch.setattr(admin_metrics, "_shared", tmp_path)
    monkeypatch.setattr(admin_metrics, "_window", [(1, {10: 1}, 0)])
    monkeypatch.setattr(admin_metrics.counters, "streams", 1)
    monkeypatch.setattr("app.modules.admin.monitor.repository.host", lambda: {"ticks": [110, 65]})
    for name, age in (("sibling", 0), ("stale", 10)):
        sample = {"seconds": 1, "latency": {20: 2}, "streams": 3, "errors": 0}
        (tmp_path / (name + ".json")).write_text(json.dumps([time.monotonic() - age, [sample]]))
    result = live_sample({"ticks": [100, 60]})
    assert result["cpu"] == 50 and result["latency"] == 20
    assert result["workers"] == 2 and result["streams"] == 4 and result["requests"] == 3


def test_admin_creates_first_teacher_and_distinguishes_conflicts(admin):
    client, factory = admin
    with factory.begin() as db:
        db.get(User, 2).role = UserRole.TEACHING_ASSISTANT
    body = {"role": "teacher", "name": "Minh An", "phone": "0900777777"}
    duplicate = client.post("/admin/accounts", json={**body, "phone": "0900000003"})
    assert duplicate.status_code == 409 and "điện thoại" in duplicate.json()["detail"]
    created = client.post("/admin/accounts", json=body)
    assert created.status_code == 201
    login = client.post("/login", json={"phone_number": body["phone"], "password": created.json()["temporary_password"]})
    assert login.status_code == 200 and login.json()["must_change_password"]
    again = client.post("/admin/accounts", json={**body, "phone": "0900777778"})
    assert again.status_code == 409 and "giáo viên chính" in again.json()["detail"]
    edit = client.post("/admin/accounts/3", json={"action": "edit", "version": 0, "person": body})
    assert edit.status_code == 409 and "giáo viên chính" in edit.json()["detail"]
    with factory() as db:
        assert db.scalars(select(User.id).where(User.role == UserRole.TEACHER)).all() == [created.json()["id"]]


def test_admin_temporary_secret_and_audit(admin):
    client, factory = admin
    body = {"role": "teaching_assistant", "name": "Lan", "phone": "0900777777"}
    created = client.post("/admin/accounts", json=body)
    assert created.status_code == 201
    password = created.json()["temporary_password"]
    assert client.post("/admin/accounts", json=body).status_code == 409
    login = client.post("/login", json={"phone_number": body["phone"], "password": password, "remember": True})
    assert login.status_code == 200 and login.json()["must_change_password"]
    assert client.get("/admin/overview", headers={"Authorization": "Bearer "+login.json()["access_token"]}).status_code == 403
    today = center_local_now().date().isoformat()
    journal = client.get("/admin/journal", params={"start":today,"end":today})
    assert journal.status_code == 200 and journal.json()["total"] >= 2
    assert password not in journal.text and login.json()["access_token"] not in journal.text
    logout = client.post("/auth/logout")
    assert logout.status_code == 204
    wrong = client.post("/login", json={"phone_number": body["phone"], "password": password + "x"})
    assert wrong.status_code == 401
    with factory() as db:
        assert db.scalar(select(AuditEntry).where(AuditEntry.action=="Tạo tài khoản"))
        owner = db.scalar(select(User.id).where(User.phone_number == body["phone"]))
        assert db.scalar(select(AuditEntry).where(AuditEntry.action == "Đăng xuất")).target == f"Phiên tài khoản #{owner}"
        failed = db.scalar(select(AuditEntry).where(AuditEntry.status == 401))
        assert failed.actor is None and failed.target == f"Tài khoản #{owner}"


def test_admin_reset_forces_student_password_change_before_lms_access(admin):
    client, _ = admin
    accounts = {row["id"]: row for row in client.get("/admin/accounts").json()}
    for uid in (2, 3, 4):
        result = client.post(f"/admin/accounts/{uid}", json={"action": "reset", "version": accounts[uid]["version"]})
        assert result.status_code == 200
        secret = result.json()["temporary_password"]
        if uid != 4:
            assert secret and secret != "1"
            continue
        assert secret == "1"

    credentials = {"phone_number": "0900000004", "password": "1"}
    login = client.post("/login", json=credentials)
    assert login.status_code == 200 and login.json()["must_change_password"]
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    assert client.get("/schedule/upcoming", headers=headers).status_code == 403
    new_password = "example-student-pass"
    assert client.put("/change-password", headers=headers, json={"new_password": new_password}).status_code == 200
    assert client.post("/login", json=credentials).status_code == 401
    login = client.post("/login", json={**credentials, "password": new_password})
    assert login.status_code == 200 and not login.json()["must_change_password"]
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    assert client.get("/schedule/upcoming", headers=headers).status_code == 200


def test_admin_creates_students_with_initial_password_and_staff_with_random(admin):
    client, _ = admin
    student = client.post("/admin/accounts", json={"name": "Mai", "phone": "0900557777", "role": "student", "grade": 10,
                                                       "school": "THPT Chu Văn An"})
    assistant = client.post("/admin/accounts", json={"name": "Hà", "phone": "0900558888", "role": "teaching_assistant"})
    assert student.status_code == assistant.status_code == 201
    assert student.json()["temporary_password"] == "1"
    assert assistant.json()["temporary_password"] not in (None, "1")
    for phone, password in (("0900557777", "1"), ("0900558888", assistant.json()["temporary_password"])):
        login = client.post("/login", json={"phone_number": phone, "password": password})
        assert login.status_code == 200 and login.json()["must_change_password"]


def test_admin_optional_student_birth_date(admin):
    client, factory = admin
    body = {"name": "Mai", "phone": "0900557777", "role": "student", "grade": 10, "school": "THPT Chu Văn An"}
    for invalid in ("2010-02-29", "2999-01-01", 0):
        assert client.post("/admin/accounts", json={**body, "date_of_birth": invalid}).status_code == 422
    body["date_of_birth"] = "2012-02-29"
    staff = {"name": "Mai", "phone": "0900557777", "role": "teaching_assistant", "date_of_birth": body["date_of_birth"]}
    assert client.post("/admin/accounts", json=staff).status_code == 422
    created = client.post("/admin/accounts", json=body)
    assert created.status_code == 201
    with factory() as db:
        assert db.get(Student, created.json()["id"]).date_of_birth.isoformat() == body["date_of_birth"]


def test_admin_student_school_grade_and_parent_phone(admin):
    client, factory = admin
    body = {"name": "Mai", "phone": "0900557777", "role": "student", "grade": 10, "school": "  THPT Chu Văn An  "}
    for missing, words in (("school", "trường"), ("grade", "khối")):
        refused = client.post("/admin/accounts", json={k: v for k, v in body.items() if k != missing})
        assert refused.status_code == 409 and words in refused.json()["detail"]
    assert client.post("/admin/accounts", json={**body, "school": "   "}).status_code == 409
    assert client.post("/admin/accounts", json={**body, "school": "a" * 256}).status_code == 422
    assert client.post("/admin/accounts", json={**body, "parent": "12345"}).status_code == 422
    for extra in ({"school": "THPT Chu Văn An"}, {"parent": "0911222333"}):
        staff = dict(name="Hà", phone="0900558888", role="teaching_assistant", **extra)
        assert client.post("/admin/accounts", json=staff).status_code == 422
    first = client.post("/admin/accounts", json=body)
    second = client.post("/admin/accounts", json={**body, "phone": "0900557778", "parent": "0911222333"})
    assert first.status_code == second.status_code == 201
    with factory() as db:
        saved = [db.get(Student, row.json()["id"]) for row in (first, second)]
        assert [(s.school_name, s.parent_phone, s.grade) for s in saved] == [
            ("THPT Chu Văn An", None, 10), ("THPT Chu Văn An", "0911222333", 10)]


def test_account_lifecycle_and_stale_commands(admin):
    client, _ = admin
    body = {"name": "Lan", "phone": "0900556666", "role": "student", "grade": 11}
    result = client.post("/admin/accounts", json={**body, "school": "THPT Chu Văn An"})
    assert result.status_code == 201
    uid = result.json()["id"]
    path = f"/admin/accounts/{uid}"
    def row():
        return next(u for u in client.get("/admin/accounts").json() if u["id"] == uid)
    def change(action, **extra):
        return client.post(path, json=dict(action=action, version=row()["version"], **extra))
    assert row()["grade"] == 11
    assert change("edit", person={**body, "name": "Ngọc"}).status_code == 200
    assert row()["name"] == "Ngọc"
    old = row()["version"]
    assert change("lock").status_code == 200 and not row()["active"]
    assert client.post(path, json={"action": "unlock", "version": old}).status_code == 409
    assert change("unlock").status_code == 200 and row()["active"]
    previous = client.post("/login", json={"phone_number": body["phone"],
                                              "password": result.json()["temporary_password"], "remember": True})
    assert previous.status_code == 200
    secret = change("reset").json()["temporary_password"]
    assert client.get("/me", headers={"Authorization": "Bearer " + previous.json()["access_token"]}).status_code == 401
    assert client.post("/auth/refresh").status_code == 401
    login = client.post("/login", json={"phone_number": body["phone"], "password": secret, "remember": True})
    assert login.status_code == 200 and login.json()["must_change_password"]
    token = row()["sessions"][0]["id"]
    assert change("session", session_id=token).status_code == 200 and not row()["sessions"]
    # Single-session revocation affects remembering only. Revoke-all also invalidates access.
    assert client.get("/me", headers={"Authorization": "Bearer " + login.json()["access_token"]}).status_code == 200
    assert client.post("/auth/refresh").status_code == 401
    assert change("session", session_id=token).status_code == 409
    assert change("revoke").status_code == 200
    assert client.get("/me", headers={"Authorization":"Bearer "+login.json()["access_token"]}).status_code == 401
    for action in ("lock", "reset", "revoke", "session"):
        assert client.post("/admin/accounts/1", json={"action": action, "version": 0}).status_code == 403


def test_trace_export_and_permissions(admin):
    client, factory = admin
    day = center_local_now().date().isoformat()
    params = {"start": day, "end": day, "rows": 3}
    denied = client.post("/admin/journal/export", params=params, headers=auth(4))
    assert denied.status_code == 403
    ok = client.post("/admin/journal/export", params=params)
    assert ok.status_code == 204
    rows = client.get("/admin/journal", params=params).json()["items"]
    assert [item["status"] for item in rows] == [204, 403]
    assert [item["trace"] for item in rows] == [r.headers["x-request-id"] for r in (ok, denied)]
    assert all("_trace" not in row["changes"] for row in rows)
    assert client.get("/admin/journal", params=params, headers=auth(2)).status_code == 403
    failed = client.get("/teacher/reports/classes/export", headers=auth(4))
    assert failed.status_code >= 400
    paper = client.put("/teacher/exams/papers/42/answers", headers=auth(4), json={})
    assert paper.status_code >= 400
    with factory() as db:
        assert db.scalar(select(AuditEntry).where(AuditEntry.area == "Báo cáo"))
        assert db.scalar(select(AuditEntry).where(AuditEntry.action == "Sửa đáp án đề thi"))


def test_browser_allowlist_and_trace_privacy(admin, monkeypatch):
    from app.core import request_log
    from app.core.logger import logger, trace_id
    client, factory = admin
    monkeypatch.setattr(request_log, "_recent", request_log.OrderedDict())
    records = []
    sink = logger.add(lambda msg: records.append(msg.record))
    try:
        event = {"kind": "runtime", "area": "student", "category": "TypeError"}
        for _ in range(2):
            assert client.post("/client-errors", json=event).status_code == 204
        assert client.post("/client-errors", json=dict(event, message="private-body")).status_code == 422
        assert client.post("/client-errors", json=event, headers={"Authorization": "Bearer private-token"}).status_code == 401
        res = client.get("/private-path?secret=private-query", headers={"x-request-id": "private-input"})
        assert res.status_code == 404
    finally:
        logger.remove(sink)
    assert len(res.headers["x-request-id"]) == 32
    assert records[-1]["extra"]["trace"] == res.headers["x-request-id"]
    assert trace_id.get() is None
    assert sum(r["message"].startswith("browser ") for r in records) == 1
    assert all("private-" not in r["message"] for r in records)
    with factory() as db:
        assert db.scalar(select(AuditEntry)) is None


def test_teacher_grade_prices_and_concurrent_edits(admin):
    client, _ = admin
    url = "/teacher/finance/rates"
    price = {"scope": "grade", "target": 12, "kind": "fixed", "value": 220000, "starts_on": "2026-09-01", "revision": 0}
    for uid in [1, 3, 4]:
        assert client.get(url, headers=auth(uid)).status_code == 403
        assert client.put(url, headers=auth(uid), json=price).status_code == 403
    h = auth(2)
    assert client.get(url, headers=h).json()["rates"] == []
    for changes in [{"kind": "discount"}, {"value": 0}, {"target": 9}, {"ends_on": "2026-12-01"},
                    {"value": True}, {"value": -1}, {"unknown": 5}]:
        assert client.put(url, headers=h, json=price | changes).status_code == 422
    assert client.put(url, headers=h, json=price).status_code == 204
    assert client.put(url, headers=h, json=price | {"value": 300000}).status_code == 409
    assert client.put(url, headers=h, json=price | {"revision": 1}).status_code == 409
    new = price | {"revision": 1, "starts_on": "2027-01-01", "value": 240000}
    assert client.put(url, headers=h, json=new).status_code == 204
    data = client.get(url, headers=h).json()
    assert [r["value"] for r in data["rates"]] == [240000, 220000]
    assert client.put(url, headers=h, json=new | {"id": data["rates"][0]["id"], "revision": 2,
                                                     "value": 230000}).status_code == 204
    assert client.get(url, headers=h).json()["rates"][0]["value"] == 230000


def test_tuition_rates_lowest_without_stacking(admin):
    from datetime import date, datetime

    from app.models.classroom import Class
    from app.models.schedule import ClassSession
    from app.models.tuition import TuitionCharge, TuitionRate
    from app.modules.finance.teacher.service import lesson_price

    client, factory = admin
    with factory.begin() as db:
        db.add(Class(id=1, name="12A", grade=12, starts_at=datetime(2026, 9, 1)))
        db.flush()
        db.add(ClassSession(id=1, class_id=1, topic="Toán", starts_at=datetime(2026, 12, 10, 8),
                            ends_at=datetime(2026, 12, 10, 10)))
    url = "/teacher/finance/rates"
    h = auth(2)

    def put(revision, scope, target, kind, value, start="2026-12-01", end=None, **extra):
        return client.put(url, headers=h, json=dict(revision=revision, scope=scope, target=target, kind=kind,
                                                     value=value, starts_on=start, ends_on=end, **extra)).status_code

    assert put(0, "grade", 12, "fixed", 220000) == 204
    assert put(1, "student", 4, "percent", 101) == 422
    assert put(1, "student", 77, "discount", 20000) == 409
    assert put(1, "student", 4, "percent", 20) == 422
    assert put(1, "session", 1, "percent", 20, "2026-12-10", "2026-12-10") == 422
    # Existing rates still determine historical tuition, even though new writes are disabled.
    with factory.begin() as db:
        db.add(TuitionRate(teacher_id=2, scope="student", target=4, kind="percent", value=20,
                           starts_on=date(2026, 12, 1), ends_on=date(2026, 12, 10)))
    assert put(2, "student", 4, "fixed", 0, start="2026-12-10") == 409
    assert put(2, "session", 1, "fixed", 150000) == 409
    assert put(2, "session", 1, "fixed", 150000, "2026-12-10", "2026-12-10") == 204
    assert put(3, "student", 4, "discount", 50000, "2026-12-12", "2026-12-13") == 204
    assert put(4, "student", 4, "fixed", 0, "2026-12-14") == 204
    with factory.begin() as db:
        rates = db.query(TuitionRate).all()
        assert lesson_price(rates, 11, 4, 2, date(2026, 12, 9)) is None
        assert lesson_price(rates, 12, 4, 2, date(2026, 11, 30)) is None
        for day, expected in [(9, 176000), (10, 150000), (11, 220000), (12, 170000), (14, 0)]:
            assert lesson_price(rates, 12, 4, 1 if day == 10 else 2, date(2026, 12, day)) == expected
        assert db.query(TuitionCharge).count() == 0


def test_manual_tuition_routes_removed(admin):
    client, _ = admin
    root = "/teacher/finance/charges/"
    for method, path in [("POST", "2025-12-01"), ("PUT", "1"), ("POST", "1/receipts")]:
        assert client.request(method, root + path, headers=auth(2), json={}).status_code == 404


def test_old_charge_cannot_be_reused_for_attendance(admin):
    from datetime import date
    from uuid import uuid4

    from app.models.tuition import TuitionCharge

    client, factory = admin
    period = "2025-12-01"
    with factory.begin() as db:
        billable_lesson(db, 2, 4, period, 500)
        db.add(TuitionCharge(teacher_id=2, student_id=4, period=date.fromisoformat(period), amount=900))
    root = "/teacher/finance"
    ledger = client.get(root, headers=auth(2), params={"period": period, "received_period": period}).json()
    assert [r["amount"] for r in ledger["charges"]] == [500]
    payment = dict(student_id=4, period=period, amount=300, expected=500, previous_paid=0,
                   received_on=period, method="cash", client_key=str(uuid4()))
    assert client.post(root + "/attendance/receipts", headers=auth(2), json=payment).status_code == 409
    with factory.begin() as db:
        assert db.query(TuitionCharge).one().amount == 900


def test_receipt_correction_credit_and_refund(admin):
    from uuid import uuid4

    client, factory = admin
    root = "/teacher/finance"
    dec, jan = "2025-12-01", "2026-01-01"
    def post(path, data, expected=204, actor=2):
        response = client.post(root + path, headers=auth(actor), json=data)
        assert response.status_code == expected, response.text

    def ledger(period):
        return client.get(root, headers=auth(2), params={"period": period, "received_period": dec}).json()

    with factory.begin() as db:
        billable_lesson(db, 2, 4, dec, 500)
        billable_lesson(db, 2, 4, jan, 100)
    pay = {"amount": 300, "received_on": dec, "method": "cash", "client_key": str(uuid4())}
    post("/attendance/receipts", dict(pay, student_id=4, period=dec, expected=500, previous_paid=0))
    path = f"/charges/{ledger(dec)['charges'][0]['id']}/receipts"
    edit = path + "/" + pay["client_key"] + "/correct"
    data = dict(pay, reason="Nhầm số tiền", student_id=4, period=dec, source_paid=300,
                source_expected=500, expected=500, previous_paid=300, amount=800, client_key=str(uuid4()))
    post(edit, data, 403, 3)
    post(edit, dict(data, source_paid=200), 409)
    post(edit, data)
    post(edit, data)
    post(edit, dict(data, client_key=str(uuid4())), 409)
    assert {r["replacement_id"] for r in ledger(dec)["receipts"]} == {None, data["client_key"]}
    carry = {"kind": "carry", "student_id": 4, "period": dec, "expected": 500, "previous_paid": 800,
                 "amount": 150, "client_key": str(uuid4())}
    post("/adjustments", carry, 403, 3)
    post("/adjustments", dict(carry, amount=301), 409)
    post("/adjustments", carry)
    post("/adjustments", carry)
    post("/adjustments", dict(carry, client_key=str(uuid4())), 409)
    assert ledger(jan)["charges"][0]["paid"] == 150
    post("/attendance/receipts", dict(pay, amount=1, client_key=str(uuid4()), student_id=4,
                                      period=jan, expected=100, previous_paid=150), 409)
    refund = dict(carry, kind="refund", previous_paid=650, method="cash", occurred_on=dec, client_key=str(uuid4()))
    post("/adjustments", refund, 422)
    post("/adjustments", dict(refund, reason="Trả lại tiền thừa"))
    assert ledger(dec)["charges"][0]["paid"] == 500
    assert len(ledger(dec)["receipts"]) == 3
    current = center_local_now().date().replace(day=1).isoformat()
    history = client.get(root, headers=auth(2), params={"period": dec, "received_period": current}).json()
    assert [r["id"] for r in history["receipts"] if r["kind"] == "carry"] == [carry["client_key"]]
    assert client.put(root + path + "/" + data["client_key"] + "/cancel", headers=auth(2),
                      json={"reason": "Sai"}).status_code == 409


def test_move_payment_between_students_preserves_receipt_and_cash(admin):
    from uuid import uuid4

    client, factory = admin
    with factory.begin() as db:
        db.add(User(id=5, full_name="Ngọc Mai", phone_number="0900000005",
                    hashed_password="private", role=UserRole.STUDENT))
        db.flush()
        db.add(Student(user_id=5, grade=11))
    root = "/teacher/finance"
    headers = auth(2)
    dec, jan = "2025-12-01", "2026-01-01"
    def ledger(month):
        return client.get(root, headers=headers, params={"period": month, "received_period": dec}).json()

    with factory.begin() as db:
        billable_lesson(db, 2, 4, dec, 500)
        billable_lesson(db, 2, 5, jan, 500)
    pay = {"amount": 200, "received_on": dec, "method": "cash", "client_key": str(uuid4())}
    assert client.post(root + "/attendance/receipts", headers=headers,
                       json=dict(pay, student_id=4, period=dec, expected=500, previous_paid=0)).status_code == 204
    path = root + f"/charges/{ledger(dec)['charges'][0]['id']}/receipts"
    edit = path + "/" + pay["client_key"] + "/correct"
    data = dict(pay, reason="Nhầm học sinh", student_id=5, period=jan, source_paid=200,
                source_expected=500, expected=500, previous_paid=0, client_key=str(uuid4()))
    assert client.post(edit, headers=headers, json=dict(data, previous_paid=100)).status_code == 409
    assert ledger(dec)["charges"][0]["paid"] == 200
    assert client.post(edit, headers=headers, json=data).status_code == 204
    assert ledger(dec)["charges"][0]["paid"] == 0
    assert ledger(jan)["charges"][0]["paid"] == 200
    assert sum(r["amount"] for r in ledger(dec)["receipts"] if not r["cancelled_at"]) == 200
