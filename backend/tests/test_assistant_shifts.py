from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.core import clock
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class
from app.models.notification import Notification
from app.models.schedule import ClassSession
from app.models.user import User

URL = "/teacher/schedule/shifts"
START = datetime(2026, 12, 1, 8)


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=10))}


@pytest.fixture
def shifts(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    now = [START - timedelta(hours=1)]
    monkeypatch.setattr(clock, "center_local_now", lambda: now[0])
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with factory.begin() as db:
        for uid in range(1, 6):
            role = {1: UserRole.TEACHER, 5: UserRole.STUDENT}.get(uid, UserRole.TEACHING_ASSISTANT)
            db.add(User(id=uid, full_name=str(uid), role=role, is_active=True, phone_number=f"091000000{uid}",
                        must_change_password=False, hashed_password="test"))
        db.flush()
        for i in (1, 2):
            db.add(Class(id=i, name=f"12A{i}", grade=12, starts_at=now[0], assistant_id=i+1))
        db.flush()
        for i, hour in enumerate([0, 3, 6, 8, 10], 1):
            db.add(ClassSession(id=i, class_id=2 if i == 2 else 1, topic="Test", teaching_week=i,
                                starts_at=START + timedelta(hours=hour), ends_at=START + timedelta(hours=hour+1),
                                status="cancelled" if i == 5 else "scheduled"))
    return TestClient(app, headers=auth(2)), now, factory


@pytest.mark.parametrize("offset_us, eligible", [
    (-100_000, True), (0, True), (100_000, False), (900_000, False), (3_600_000_000, False),
])
def test_first_assignment_never_backdates_a_shift(shifts, offset_us, eligible):
    client, now, factory = shifts
    with factory.begin() as db:
        db.get(Class, 1).assistant_id = None
    now[0] = START + timedelta(microseconds=offset_us)
    path = URL + "/assignment/1"
    body = {"previous_id": None, "assistant_id": 2}
    assert client.put(path, headers=auth(1), json=body).status_code == 204
    with factory() as db:
        cutoff = db.get(Class, 1).assigned_at
        # MySQL DATETIME stores whole seconds. Rounding down could grant a past shift.
        assert cutoff.microsecond == 0
        assert now[0] <= cutoff < now[0] + timedelta(seconds=1)
    now[0] = START + timedelta(hours=1)
    assert client.put(path, headers=auth(1), json=body).status_code == 204
    expected = [1, 3, 4] if eligible else [3, 4]
    month = client.get(URL + "/month").json()
    assert [s["id"] for s in month["shifts"]] == expected
    assert month["completed"] == int(eligible)
    week = client.get("/teacher/schedule/weekly?week_start=2026-11-30").json()
    assert [s["id"] for s in week["sessions"]] == expected
    assert client.get("/teacher/sessions/1/attendance").status_code == (200 if eligible else 404)
    now[0] = START + timedelta(hours=12)
    assert client.get(URL + "/month").json()["completed"] == len(expected)


def test_reassignment_mid_lesson_preserves_original_owner(shifts):
    client, now, _ = shifts
    now[0] = START + timedelta(minutes=15)
    response = client.put(URL + "/assignment/1", headers=auth(1), json={"previous_id": 2, "assistant_id": 4})
    assert response.status_code == 204
    assert client.get(URL + "/month").json()["completed"] == 0
    now[0] = START + timedelta(hours=12)
    for uid, expected in [(2, [1]), (4, [3, 4])]:
        data = client.get(URL + "/month", headers=auth(uid)).json()
        assert [s["id"] for s in data["shifts"]] == expected
        assert data["completed"] == len(expected)


def test_month_assignment_and_permissions(shifts):
    client, now, _ = shifts
    assert client.get(URL + "/month", headers=auth(1)).status_code == 403
    assert client.get(URL, headers=auth(5)).status_code == 403
    assert client.get(URL + "/assignment").status_code == 403
    data = {"previous_id": 2, "assistant_id": 4}
    path = URL + "/assignment/1"
    assert client.put(path, json=data).status_code == 403
    now[0] = START + timedelta(hours=1)
    assert client.put(path, json=data, headers=auth(1)).status_code == 204
    assert client.put(path, json={**data, "assistant_id": 3}, headers=auth(1)).status_code == 409
    assert [s["id"] for s in client.get(URL + "/month").json()["shifts"]] == [1]
    assert [s["id"] for s in client.get(URL + "/month", headers=auth(4)).json()["shifts"]] == [3, 4]
    now[0] = datetime(2027, 1, 1)
    assert client.get(URL + "/month").json()["shifts"] == []


@pytest.mark.parametrize("decision,owner", [("accept", 4), ("reject", 2)])
def test_moved_cover_requires_fresh_consent(shifts, decision, owner):
    client, _, _ = shifts
    assert client.post(URL, json={"session_id": 4, "recipient_id": 4}).status_code == 204
    assert client.put(URL + "/1", headers=auth(4), json={"action": "accept"}).status_code == 204
    start = START + timedelta(hours=8)
    end = start + timedelta(hours=1)
    for day in (2, 3):
        data = dict(expected_time=dict(starts_at=start.isoformat(), ends_at=end.isoformat()),
                    target_date=f"2026-12-{day:02d}", target_shift="evening")
        assert client.put("/teacher/sessions/4/move", headers=auth(1), json=data).status_code == 204
        start, end = datetime(2026, 12, day, 18), datetime(2026, 12, day, 21)
        board = client.get(URL, headers=auth(4)).json()
        request, = board["requests"]
        assert request["source"]["owner"] == 2 and request["recipient"] == 4
        assert request["id"] == day
    assert client.put(URL + "/2", headers=auth(4), json={"action": "accept"}).status_code == 409
    assert client.put(URL + "/3", headers=auth(4), json={"action": decision}).status_code == 204
    board = client.get(URL).json()
    assert not board["requests"]
    assert next(row["owner"] for row in board["shifts"] if row["id"] == 4) == owner


@pytest.mark.parametrize("decision,owners", [("accept", {3: 3, 2: 2}), ("reject", {3: 2, 2: 3})])
def test_moved_swap_reconfirms_both_halves(shifts, decision, owners):
    client, _, _ = shifts
    assert client.post(URL, json={"session_id": 3, "recipient_id": 3, "exchange_id": 2}).status_code == 204
    assert client.put(URL + "/1", headers=auth(3), json={"action": "accept"}).status_code == 204
    start = START + timedelta(hours=6)
    data = dict(expected_time=dict(starts_at=start.isoformat(), ends_at=(start + timedelta(hours=1)).isoformat()),
                target_date="2026-12-02", target_shift="evening")
    assert client.put("/teacher/sessions/3/move", headers=auth(1), json=data).status_code == 204
    # While waiting, each lesson returns to its class's main assistant, nobody holds both.
    for uid, session_id in ((2, 3), (3, 2)):
        rows = client.get(URL + "/month", headers=auth(uid)).json()["shifts"]
        assert (session_id, "primary") in [(s["id"], s["kind"]) for s in rows]
    request, = client.get(URL, headers=auth(3)).json()["requests"]
    assert (request["sender"], request["recipient"]) == (2, 3)
    assert (request["source"]["id"], request["exchange"]["id"]) == (3, 2)
    assert client.put(URL + f"/{request['id']}", headers=auth(3), json={"action": decision}).status_code == 204
    board = client.get(URL).json()
    assert {row["id"]: row["owner"] for row in board["shifts"] if row["id"] in owners} == owners


def test_moved_swap_keeps_partner_lesson_that_already_started(shifts):
    client, now, _ = shifts
    assert client.post(URL, json={"session_id": 3, "recipient_id": 3, "exchange_id": 2}).status_code == 204
    assert client.put(URL + "/1", headers=auth(3), json={"action": "accept"}).status_code == 204
    now[0] = START + timedelta(hours=3, minutes=30)
    start = START + timedelta(hours=6)
    data = dict(expected_time=dict(starts_at=start.isoformat(), ends_at=(start + timedelta(hours=1)).isoformat()),
                target_date="2026-12-02", target_shift="evening")
    assert client.put("/teacher/sessions/3/move", headers=auth(1), json=data).status_code == 204
    rows = client.get(URL + "/month", headers=auth(2)).json()["shifts"]
    assert (2, "swap") in [(s["id"], s["kind"]) for s in rows]
    request, = client.get(URL, headers=auth(3)).json()["requests"]
    assert request["exchange"] is None and request["source"]["id"] == 3


def test_shifts_require_password_change_first(shifts):
    client, _, factory = shifts
    assert client.post(URL, json={"session_id": 1}).status_code == 204
    with factory.begin() as db:
        for uid in (1, 2, 4):
            db.get(User, uid).must_change_password = True
    assert client.get(URL + "/month").status_code == 403
    assert client.post(URL, json={"session_id": 3}).status_code == 403
    assert client.put(URL + "/1", headers=auth(4), json={"action": "accept"}).status_code == 403
    body = {"previous_id": 2, "assistant_id": 3}
    assert client.put(URL + "/assignment/1", headers=auth(1), json=body).status_code == 403
    assert client.put(URL + "/1", headers=auth(3), json={"action": "accept"}).status_code == 204


def test_open_cover_and_swap(shifts):
    client, _, factory = shifts
    assert client.post(URL, json={"session_id": 2}).status_code == 403
    assert client.post(URL, json={"session_id": 1}).status_code == 204
    assert client.post(URL, json={"session_id": 1}).status_code == 409
    assert client.put(URL + "/1", json={"action": "accept"}).status_code == 403
    assert client.put(URL + "/1", headers=auth(4), json={"action": "accept"}).status_code == 204
    assert client.put(URL + "/1", headers=auth(3), json={"action": "accept"}).status_code == 409
    with factory() as db:
        assert {n.user_id for n in db.query(Notification).filter_by(title="Đã nhận ca")} == {1, 2}
    assert client.post(URL, json={"session_id": 3, "recipient_id": 3, "exchange_id": 2}).status_code == 204
    assert client.put(URL + "/2", headers=auth(4), json={"action": "accept"}).status_code == 403
    assert client.put(URL + "/2", headers=auth(3), json={"action": "accept"}).status_code == 204
    for uid, expected in [(2, [(2, "swap"), (4, "primary")]), (3, [(3, "swap")]), (4, [(1, "cover")])]:
        items = client.get(URL + "/month", headers=auth(uid)).json()["shifts"]
        assert [(s["id"], s["kind"]) for s in items] == expected
        week = client.get("/teacher/schedule/weekly?week_start=2026-11-30", headers=auth(uid))
        assert [(s["id"], s.get("duty", "primary")) for s in week.json()["sessions"]] == expected
        for sid, duty in expected:
            if duty == "primary":
                continue
            detail = client.get(f"/teacher/sessions/{sid}", headers=auth(uid)).json()
            assert detail["duty"] == duty
            assert client.get(f"/teacher/score-forms/{sid}", headers=auth(uid)).status_code == 200
            assert client.get(f"/teacher/classes/{detail['class_id']}/grades", headers=auth(uid)).status_code == 404


def test_automatic_attendance_and_scoped_reads(shifts):
    client, now, _ = shifts
    assert client.get(URL + "/month").json()["completed"] == 0
    assert client.post(URL, json={"session_id": 1, "recipient_id": 4}).status_code == 204
    assert client.put(URL + "/1", headers=auth(4), json={"action": "accept"}).status_code == 204
    assert client.get("/teacher/sessions/1/attendance").status_code == 404
    assert client.get("/teacher/sessions/1/attendance", headers=auth(4)).status_code == 200
    assert client.get("/teacher/classes/2/students").status_code == 404
    assert client.get("/teacher/classes/2/grades").status_code == 404
    assert client.get("/teacher/reports/classes?month=2026-12&class_id=2").status_code == 404
    assert client.get("/teacher/classes/2/attendance/sessions").status_code == 404
    now[0] = START + timedelta(minutes=59)
    assert client.get(URL + "/month", headers=auth(4)).json()["completed"] == 0
    now[0] += timedelta(minutes=1)
    assert client.get(URL + "/month", headers=auth(4)).json()["completed"] == 1
    assert client.get(URL + "/month").json()["completed"] == 0
    now[0] += timedelta(hours=12)
    assert client.get(URL + "/month").json()["completed"] == 2
    assert client.get(URL + "/month", headers=auth(4)).json()["completed"] == 1


def test_student_data_requires_current_assignment_even_with_direct_link(shifts):
    from app.models.classroom import ClassEnrollment
    from app.models.student import Student

    client, now, factory = shifts
    with factory.begin() as db:
        db.add(Student(user_id=5, grade=12))
        db.flush()
        db.add(ClassEnrollment(student_id=5, class_id=1, starts_at=now[0]))
    path = "/teacher/students/5/"
    profile = client.get(path + "profile").json()
    assert profile["full_name"]
    for uid in (3, 4):
        for resource in ("profile", "attendance", "results"):
            assert client.get(path + resource, headers=auth(uid)).status_code == 404
        assert client.put(path + "profile", json={**profile, "teacher_note": "private"}, headers=auth(uid)).status_code == 404
    assert client.get(path + "profile").json() == profile
    with factory.begin() as db:
        db.get(Class, 1).assistant_id = 4
    assert client.put(path + "profile", json=profile).status_code == 404
    assert client.get(path + "profile", headers=auth(4)).status_code == 200


def test_stale_swap_does_not_change_either_side(shifts):
    client, _, factory = shifts
    assert client.post(URL, json={"session_id": 1, "recipient_id": 3, "exchange_id": 2}).status_code == 204
    with factory.begin() as db:
        db.get(ClassSession, 2).starts_at += timedelta(minutes=10)
    assert client.put(URL + "/1", headers=auth(3), json={"action": "accept"}).status_code == 409
    assert [s["id"] for s in client.get(URL + "/month").json()["shifts"]] == [1, 3, 4]
