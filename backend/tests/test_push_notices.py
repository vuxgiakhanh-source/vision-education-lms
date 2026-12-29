"""Đẩy thông báo tới điện thoại: đăng ký thiết bị, chọn người nhận, không gửi lặp."""
import json
import os
from base64 import urlsafe_b64encode
from datetime import timedelta
from types import SimpleNamespace

import pytest
from app.core.clock import center_local_now
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.notification import Notification, PushSubscription
from app.models.user import User
from app.modules.notifications.push import service
from app.modules.notifications.push.repository import MAX_DEVICES, PushRepository
from app.modules.notifications.push.service import PushDispatcher
from app.modules.notifications.repository import NotificationRepository
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from fastapi.testclient import TestClient
from scripts.create_push_key import create_key
from sqlalchemy import create_engine, delete, select, update
from sqlalchemy.orm import sessionmaker

URL = "/notifications/push"


def encode(value):
    return urlsafe_b64encode(value).rstrip(b"=").decode()


def device(name="a"):
    point = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(
        Encoding.X962, PublicFormat.UncompressedPoint)
    return {"endpoint": f"https://fcm.googleapis.com/fcm/send/{name}",
            "keys": {"p256dh": encode(point), "auth": encode(b"0" * 16)}}


def auth(uid, version=0):
    token = create_access_token({"id": uid, "access_version": version}, timedelta(minutes=5))
    return {"Authorization": f"Bearer {token}"}


def people(db):
    for uid, role in ((1, UserRole.TEACHER), (10, UserRole.STUDENT), (11, UserRole.STUDENT), (20, UserRole.ADMIN)):
        db.add(User(id=uid, full_name=f"U{uid}", phone_number=f"p{uid}", hashed_password="x", role=role,
                    is_active=True, must_change_password=False))


@pytest.fixture
def factory(sqlite_engine):
    made = sessionmaker(bind=sqlite_engine)
    with made.begin() as db:
        people(db)
    return made


@pytest.fixture
def client(factory, monkeypatch):
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    monkeypatch.setattr(settings, "web_push_private_key", create_key())
    with TestClient(app) as opened:
        yield opened


def notify(factory, *ids, title="Bài tập mới", now=None):
    with factory.begin() as db:
        NotificationRepository(db).student_messages(ids, "materials", title, "Buổi 3", "/student-materials?week=3",
                                                    now or center_local_now())


def dispatch(factory, results=None, **options):
    sent = []

    def send(target, data):
        sent.append((target.endpoint.rsplit("/", 1)[1], json.loads(data)))
        return (results or {}).get(target.endpoint.rsplit("/", 1)[1], True)

    with PushDispatcher(factory, PushRepository, send) as dispatcher:
        dispatcher.dispatch_once(center_local_now(), **options)
    return sent


def test_public_key_is_hidden_until_configured(client, monkeypatch):
    key = client.get(URL, headers=auth(10)).json()["public_key"]
    assert len(key) == 87
    monkeypatch.setattr(settings, "web_push_private_key", "")
    assert client.get(URL, headers=auth(10)).json() == {"public_key": None}


def test_new_notice_reaches_only_its_owner_once_with_unread_count(client, factory):
    notify(factory, 10, title="Cũ")
    with factory.begin() as db:
        db.execute(update(Notification).values(push_pending=False))
    assert client.put(URL, json=device("a"), headers=auth(10)).status_code == 204
    assert client.put(URL, json=device("b"), headers=auth(11)).status_code == 204
    notify(factory, 10)
    [(name, body)] = dispatch(factory)
    assert name == "a"
    assert (body["title"], body["body"], body["href"], body["unread"]) == (
        "Bài tập mới", "Buổi 3", "/student-materials?week=3", 2)
    assert dispatch(factory) == []


def test_same_phone_moves_to_the_next_account(client, factory):
    phone = device()
    client.put(URL, json=phone, headers=auth(10))
    client.put(URL, json=phone, headers=auth(11))
    notify(factory, 10, 11)
    assert len(dispatch(factory)) == 1
    with factory() as db:
        assert db.scalars(select(PushSubscription.user_id)).all() == [11]
    # Người khác không gỡ được thiết bị này, chủ thiết bị thì được.
    body = {"endpoint": phone["endpoint"]}
    assert client.request("DELETE", URL, json=body, headers=auth(10)).status_code == 204
    notify(factory, 11)
    assert len(dispatch(factory)) == 1
    client.request("DELETE", URL, json=body, headers=auth(11))
    notify(factory, 11)
    assert dispatch(factory) == []


@pytest.mark.parametrize("change", [{"is_active": False}, {"access_version": 1}, {"must_change_password": True}])
def test_locked_account_or_new_password_stops_old_devices(client, factory, change):
    client.put(URL, json=device(), headers=auth(10))
    notify(factory, 10)
    with factory.begin() as db:
        db.execute(update(User).where(User.id == 10).values(**change))
    assert dispatch(factory) == []


def test_read_or_stale_notices_are_not_pushed(client, factory):
    client.put(URL, json=device(), headers=auth(10))
    notify(factory, 10, now=center_local_now() - timedelta(hours=2))
    assert dispatch(factory) == []
    notify(factory, 10)
    with factory.begin() as db:
        db.execute(update(Notification).values(is_read=True))
    assert dispatch(factory) == []


def test_burst_shows_latest_and_counts_all(client, factory):
    client.put(URL, json=device(), headers=auth(10))
    for number in range(8):
        notify(factory, 10, title=f"Tin {number}")
    sent = dispatch(factory)
    assert [body["title"] for _, body in sent] == [f"Tin {number}" for number in range(3, 8)]
    assert {body["unread"] for _, body in sent} == {8}


def test_unsubscribed_phone_is_removed_and_others_still_receive(client, factory):
    client.put(URL, json=device("gone"), headers=auth(10))
    client.put(URL, json=device("ok"), headers=auth(10))
    notify(factory, 10)
    assert {name for name, _ in dispatch(factory, {"gone": False})} == {"gone", "ok"}
    with factory() as db:
        assert db.scalars(select(PushSubscription.endpoint)).all() == ["https://fcm.googleapis.com/fcm/send/ok"]


def test_expired_response_cannot_delete_new_admin_registration(client, factory):
    phone = device()
    assert client.put(URL, json=phone, headers=auth(10)).status_code == 204
    with factory() as db:
        old = PushRepository(db).devices([10])
    assert client.put(URL, json=phone, headers=auth(20)).status_code == 204
    with factory.begin() as db:
        PushRepository(db).remove_expired(old)
        assert len(PushRepository(db).devices([20])) == 1


def test_coach_reminder_has_readable_text(client, factory):
    client.put(URL, json=device(), headers=auth(10))
    with factory.begin() as db:
        db.add(Notification(user_id=10, topic="coach:a:abc", created_at=center_local_now()))
    [(_, body)] = dispatch(factory)
    assert body["title"] == "Cô nhắc em đi học đều" and body["href"] == "/student-schedule"


def test_device_limit_keeps_newest(client, factory):
    for number in range(MAX_DEVICES + 2):
        client.put(URL, json=device(str(number)), headers=auth(10))
    with factory() as db:
        kept = db.scalars(select(PushSubscription.endpoint).order_by(PushSubscription.id)).all()
    assert len(kept) == MAX_DEVICES and kept[0].endswith("/2")


@pytest.mark.parametrize("endpoint", [
    "http://fcm.googleapis.com/x", "https://127.0.0.1/x", "https://evilpush.apple.com.example.com/x",
    "https://notpush.apple.com.evil.vn/x", "https://xpush.apple.com/x", "https://fcm.googleapis.com:8443/x",
    "https://a@fcm.googleapis.com/x", "https://fcm.googleapis.com:abc/x",
])
def test_server_only_contacts_browser_push_services(client, endpoint):
    assert client.put(URL, json=device() | {"endpoint": endpoint}, headers=auth(10)).status_code == 422


def test_admin_can_register_device_but_not_access_teaching_inbox(client):
    assert client.put(URL, json=device(), headers=auth(20)).status_code == 204
    assert client.get("/notifications", headers=auth(20)).status_code == 403
    assert client.put(URL, json=device()).status_code in (401, 403)
    bad = device()
    bad["keys"]["p256dh"] = "abc"
    assert client.put(URL, json=bad, headers=auth(10)).status_code == 422


def test_admin_security_burst_only_pushes_once_and_omits_account_details(client, factory, monkeypatch):
    from app.models.admin import AuditEntry
    from app.modules.admin.monitor import repository

    now = center_local_now().replace(microsecond=0)
    monkeypatch.setattr(repository, "center_local_now", lambda: now)
    for uid in (1, 10, 20):
        assert client.put(URL, json=device(str(uid)), headers=auth(uid)).status_code == 204
    with factory.begin() as db:
        db.add_all(AuditEntry(at=now, area="Tài khoản", action="Đăng nhập", target=f"Tài khoản #{uid}",
                              status=401, changes={}) for uid in (1, 10) for _ in range(10))
    repository.sample_system(factory, True)
    [(target, data)] = dispatch(factory)
    assert target == "20" and data["href"] == "/admin/security"
    assert "#" not in data["body"] and data["unread"] == 0
    now += timedelta(seconds=30)
    repository.sample_system(factory, True)
    assert dispatch(factory) == []
    # An ongoing login alert must not suppress a different account or rule.
    with factory.begin() as db:
        db.add_all(AuditEntry(at=now, area="Điểm số", action="Sửa", actor=uid, target="Bài thi",
                              status=403, changes={}) for uid in (1, 10) for _ in range(4))
    now += timedelta(seconds=30)
    repository.sample_system(factory, True)
    assert dispatch(factory) == []
    with factory.begin() as db:
        db.add(AuditEntry(at=now, area="Điểm số", action="Sửa", actor=10, target="Bài thi",
                          status=403, changes={}))
    now += timedelta(seconds=30)
    repository.sample_system(factory, True)
    [(target, data)] = dispatch(factory)
    assert target == "20" and data["href"] == "/admin/security"
    report = client.get("/admin/monitor", headers=auth(20)).json()
    assert [e["actor"] for e in report["data"]["security"] if e["kind"] == "denied"] == [10]
    assert len(report["security_history"]) == 3
    now += timedelta(minutes=5)
    repository.sample_system(factory, True)
    report = client.get("/admin/monitor", headers=auth(20)).json()
    assert all(e["kind"] == "login" for e in report["data"]["security"])
    assert len(report["security_history"]) == 3
    assert dispatch(factory) == []


def test_only_rights_changes_notify_admin(client, factory, monkeypatch):
    from app.modules.admin.monitor import repository

    assert client.put(URL, json=device("admin"), headers=auth(20)).status_code == 204
    now = center_local_now().replace(microsecond=0) + timedelta(seconds=5)
    monkeypatch.setattr(repository, "center_local_now", lambda: now)
    for field in ("notice", "assistant_rights"):
        settings_body = client.get("/admin/settings", headers=auth(20)).json()
        settings_body["data"][field] = "Tin chung" if field == "notice" else {"accounts": False, "manage": False, "journal": False}
        assert client.put("/admin/settings", json=settings_body, headers=auth(20)).status_code == 200
        repository.sample_system(factory, True)
        if field == "notice":
            assert dispatch(factory) == []
        now += timedelta(seconds=30)
    [(target, payload)] = dispatch(factory)
    assert target == "admin" and "trợ giảng" not in payload["body"]
    report = client.get("/admin/monitor", headers=auth(20)).json()
    [event] = report["data"]["security"]
    assert event["kind"] == "rights" and event["actor"] == 20
    assert report["security_stale"] is False
    now += timedelta(hours=1)
    assert client.get("/admin/monitor", headers=auth(20)).json()["security_stale"] is True


@pytest.mark.parametrize("change", ["role", "locked", "version", "logout", "switch"])
def test_pending_security_alert_respects_device_and_role_changes(client, factory, change):
    phone = device()
    assert client.put(URL, json=phone, headers=auth(20)).status_code == 204
    with factory.begin() as db:
        NotificationRepository(db).admin_security_alert(center_local_now())
        admin = db.get(User, 20)
        if change == "role":
            admin.role = UserRole.TEACHER
        elif change == "locked":
            admin.is_active = False
        elif change == "version":
            admin.access_version += 1
    if change == "logout":
        assert client.request("DELETE", URL, json=phone, headers=auth(20)).status_code == 204
    elif change == "switch":
        assert client.put(URL, json=phone, headers=auth(10)).status_code == 204
    assert dispatch(factory) == []


@pytest.mark.parametrize("status, kept", [(201, True), (404, False), (410, False), (500, True), (302, True)])
def test_send_encrypts_and_reports_removed_devices(monkeypatch, status, kept):
    monkeypatch.setattr(settings, "web_push_private_key", create_key())
    calls = []

    class Session:
        def post(self, url, data=None, headers=None, **options):
            calls.append((url, data, headers, options))
            return SimpleNamespace(status_code=status, reason="", text="", content=b"", headers={}, json=dict)

    monkeypatch.setattr(service._thread, "session", Session(), raising=False)
    target = device()
    row = SimpleNamespace(endpoint=target["endpoint"], **target["keys"])
    assert service.send(row, "Nội dung riêng") is kept
    [(url, data, headers, options)] = calls
    assert url == target["endpoint"] and options["timeout"] == 5
    assert "Nội dung riêng".encode() not in data
    assert {key.lower(): value for key, value in headers.items()}["authorization"].startswith("vapid ")


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL test")
def test_mysql_overlapping_workers_do_not_repeat_or_block():
    engine = create_engine(settings.database_url)
    made = sessionmaker(bind=engine)
    uid = 987001
    with made.begin() as db:
        db.execute(delete(User).where(User.id == uid))
        db.add(User(id=uid, full_name="Push", phone_number="push987001", hashed_password="x", role=UserRole.STUDENT,
                    is_active=True, must_change_password=False))
        db.execute(update(Notification).values(push_pending=False))
    try:
        with made.begin() as db:
            for version in (0, 1):
                PushRepository(db).save(uid, version, "https://fcm.googleapis.com/x", "p", "a", center_local_now())
        notify(made, uid)
        with made() as first, made() as second:
            claimed = PushRepository(first).claim(200)
            assert len(claimed) == 1
            assert PushRepository(second).claim(200) == []
            # Nghiệp vụ vẫn ghi được thông báo mới khi tiến trình đẩy chưa commit.
            second.rollback()
            NotificationRepository(second).student_messages([uid], "materials", "Mới", "", "/", center_local_now())
            second.commit()
            first.commit()
        with made() as db:
            assert db.scalars(select(PushSubscription.access_version).where(PushSubscription.user_id == uid)).all() == [1]
            assert len(PushRepository(db).claim(200)) == 1
    finally:
        with made.begin() as db:
            db.execute(delete(User).where(User.id == uid))
        engine.dispose()


def test_wording_is_short_enough_for_a_phone(factory, monkeypatch):
    from app.models.student import Student
    from app.modules.notifications import student

    created = center_local_now().replace(minute=1)
    file = {"grade": 12, "kind": "exercise", "teaching_week": 8, "is_reference": False, "created_at": created}
    old = created.replace(month=12, day=27, hour=18, minute=0)
    monkeypatch.setattr(student, "assignments", lambda *_: {5: {10}})
    with factory.begin() as db:
        db.add(Student(user_id=10, grade=12))
        db.flush()
        student.material_uploaded(db, SimpleNamespace(**file, name="Bài 1.2 Xác suất.PDF"))
        student.schedule_changes(db, {5: (old, old + timedelta(days=1))}, created)
        rows = db.execute(select(Notification.title, Notification.body).order_by(Notification.id)).all()
        assert rows == [("Bài tập mới · Buổi 8", "Bài 1.2 Xác suất"),
                        ("Đổi lịch học", "18:00 ngày 27/12 → 18:00 ngày 28/12")]
        student.material_uploaded(db, SimpleNamespace(**file, name="Tệp thứ hai.docx"))
        latest = db.execute(select(Notification.title, Notification.body).order_by(Notification.id.desc())).first()
        assert latest == ("Bài tập mới · Buổi 8", "Cô vừa đăng thêm nhiều tệp. Mở thư mục để xem.")
