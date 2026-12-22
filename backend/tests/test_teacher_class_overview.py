from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, select
from sqlalchemy.orm import sessionmaker

from app.core import clock
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAttendance, SessionsTransfer
from app.models.student import Student
from app.models.user import User

URL = "/teacher/classes"
NOW = datetime(2027, 1, 1, 12)
SETUP = dict(assistant_id=99, title="[TEST] Toán 12A", grade=12, capacity=32, first_date="2027-01-04",
             last_date="2027-01-14", weekly_slots=[dict(weekday=4, shift="evening"),
                                                  dict(weekday=1, shift="morning")])


def auth(uid):
    return {"Authorization": "Bearer " + create_access_token({"id": uid}, timedelta(minutes=5))}


@pytest.fixture
def api(sqlite_engine, monkeypatch):
    factory = sessionmaker(bind=sqlite_engine)
    with factory.begin() as db:
        for uid, role in [(1, UserRole.TEACHER), (2, UserRole.STUDENT), (99, UserRole.TEACHING_ASSISTANT)]:
            db.add(User(id=uid, full_name="[TEST]", role=role, phone_number=str(uid),
                        hashed_password="unused", must_change_password=False))
        db.flush()
        db.add(Student(user_id=2, grade=12))
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)
    with TestClient(app, headers=auth(1)) as client:
        yield client, factory


def test_class_schedule_and_counts(api, monkeypatch):
    client, factory = api
    assert client.get(URL, headers=auth(2)).status_code == 403
    assert client.post(URL, headers=auth(2), json=SETUP).status_code == 403
    response = client.post(URL, json=SETUP)
    assert response.status_code == 201
    cid = response.json()["id"]
    details = client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"]
    assert [s["teaching_week"] for s in details] == [1, 2, 3, 4]
    assert [s["starts_at"][:16] for s in details] == [
        "2027-01-04T07:30", "2027-01-07T18:00", "2027-01-11T07:30", "2027-01-14T18:00",
    ]
    assert client.get(URL).json()[0]["status"] == "upcoming"
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=cid, starts_at=NOW, ends_at=datetime(2027, 1, 12)))
        db.get(ClassSession, details[-1]["id"]).status = "cancelled"
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 4, 8))
    row, = client.get(URL).json()
    assert (row["students"], row["capacity"], row["lessons"], row["status"]) == (1, 32, 3, "live")
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 15))
    row, = client.get(URL).json()
    assert row["status"] == "ended" and row["students"] == 0


def test_no_end_and_late_conflict_leave_no_partial_rows(api):
    client, factory = api
    first = dict(SETUP, first_date="2027-01-11", last_date=None)
    assert client.post(URL, json=first).status_code == 201
    assert client.post(URL, json=first).status_code == 409
    assert client.post(URL, json=dict(SETUP, title="[test]   TOÁN 12a")).status_code == 409
    conflict = client.post(URL, json=dict(SETUP, title="[TEST] 11B", grade=11))
    assert conflict.status_code == 409 and "11/01/2027" in conflict.json()["detail"]
    with factory() as db:
        assert len(db.scalars(select(Class)).all()) == 1
        assert len(db.scalars(select(ClassSession)).all()) == 2


@pytest.mark.parametrize("change", [
    dict(title="  "), dict(grade=9), dict(capacity=0), dict(weekly_slots=[]),
    dict(weekly_slots=SETUP["weekly_slots"] * 2), dict(first_date="2027-01-05"),
    dict(first_date="2026-12-28"), dict(last_date="2027-01-03"), dict(last_date="2027-01-05"),
    dict(last_date="9999-12-31"),
])
def test_invalid_class(api, change):
    client, _ = api
    assert client.post(URL, json={**SETUP, **change}).status_code == 422
    assert client.get(URL).json() == []


def test_official_roster_and_atomic_placement(api):
    client, factory = api
    with factory.begin() as db:
        for uid in (3, 4, 5, 6):
            db.add(User(id=uid, full_name="[TEST] An", phone_number=str(uid),
                        role=UserRole.STUDENT, hashed_password="unused"))
        db.flush()
        for uid in (3, 4, 5, 6):
            db.add(Student(user_id=uid, grade=11 if uid == 5 else 12, withdrawn_at=NOW if uid == 6 else None))
        for cid in (1, 2):
            db.add(Class(id=cid, name="[TEST] Lớp", grade=12, default_capacity=2, starts_at=NOW-timedelta(days=8)))
            db.flush()
            db.add(ClassSession(id=cid, class_id=cid, topic="[TEST]", teaching_week=3,
                                starts_at=NOW-timedelta(days=2), ends_at=NOW-timedelta(days=1),
                                attendance_closed_at=NOW-timedelta(days=1)))
        db.flush()
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=NOW-timedelta(days=7)))
        db.add(SessionsTransfer(student_id=2, original_session_id=1, replacement_sessions_id=2))
        db.add(SessionAttendance(session_id=2, student_id=2))
        db.add(SessionAttendance(session_id=1, student_id=3))

    url = URL + "/2/students"
    assert client.get(url, headers=auth(2)).status_code == 403
    assert client.get(URL + "/99/students").status_code == 404
    roster = client.get(url).json()
    assert roster["members"] == []
    assert {row["student_id"] for row in roster["candidates"]} == {3, 4}
    assert [row["id"] for row in client.get(URL + "/1/students").json()["members"]] == [2]

    def batch(*ids):
        return {"students": [{"student_id": uid, "version": 0} for uid in ids]}

    assert client.post(url, json=batch(3), headers=auth(2)).status_code == 403
    for invalid in (2, 3, 5, 6, 999):
        assert client.post(url, json=batch(3, invalid)).status_code == 409
    assert client.post(URL + "/1/students", json=batch(3, 4)).status_code == 409
    assert client.get(url).json()["members"] == []
    assert client.post(url, json=batch(3, 4)).status_code == 204
    assert client.post(url, json=batch(3, 4)).status_code == 409
    roster = client.get(url).json()
    assert {row["id"] for row in roster["members"]} == {3, 4}
    assert not roster["candidates"]
    with factory() as db:
        rows = db.scalars(select(ClassEnrollment).where(ClassEnrollment.class_id == 2)).all()
        assert {row.student_id: row.completed_through_teaching_week for row in rows} == {3: 3, 4: 0}


def edit(title, capacity, previous_title="[TEST] Toán 12A", previous_capacity=32):
    return dict(title=title, capacity=capacity, previous_title=previous_title, previous_capacity=previous_capacity)


def test_update_class_name_and_capacity(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    other = client.post(URL, json=dict(SETUP, title="[TEST] Toán 12B", first_date="2027-01-05",
                                       weekly_slots=[dict(weekday=2, shift="afternoon")])).json()["id"]
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=cid, starts_at=NOW - timedelta(days=1)))

    assert client.put(f"{URL}/{cid}", headers=auth(2), json=edit(title="X", capacity=5)).status_code == 403
    assert client.put(f"{URL}/999", json=edit(title="X", capacity=5)).status_code == 404
    assert client.put(f"{URL}/{cid}", json=edit(title=" ", capacity=5)).status_code == 422
    # Trùng tên lớp khác đang mở cùng khối (không phân biệt hoa thường, khoảng trắng).
    taken = client.put(f"{URL}/{cid}", json=edit(title="[test]  toán 12b", capacity=5))
    assert taken.status_code == 409 and "Tên lớp" in taken.json()["detail"]
    # Sĩ số không được nhỏ hơn số em đang học.
    small = client.put(f"{URL}/{cid}", json=edit(title="[TEST] Toán 12A", capacity=0))
    assert small.status_code == 422
    with factory.begin() as db:
        db.add(User(id=3, full_name="[TEST] Bình", role=UserRole.STUDENT, phone_number="3", hashed_password="unused"))
        db.flush()
        db.add(Student(user_id=3, grade=12))
        db.add(ClassEnrollment(student_id=3, class_id=cid, starts_at=NOW - timedelta(days=1)))
    below = client.put(f"{URL}/{cid}", json=edit(title="[TEST] Toán 12A", capacity=1))
    assert below.status_code == 409 and "2 học sinh" in below.json()["detail"]

    assert client.put(f"{URL}/{cid}", json=edit(title="  [TEST]  Toán 12A1 ", capacity=2)).status_code == 204
    rows = {row["id"]: row for row in client.get(URL).json()}
    assert (rows[cid]["name"], rows[cid]["capacity"]) == ("[TEST] Toán 12A1", 2)
    assert rows[other]["name"] == "[TEST] Toán 12B"
    # Giữ nguyên tên của chính lớp này vẫn hợp lệ.
    assert client.put(f"{URL}/{cid}", json=edit(title="[TEST] Toán 12A1", capacity=3, previous_title="[TEST] Toán 12A1", previous_capacity=2)).status_code == 204


def test_ended_class_cannot_be_edited(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    with factory.begin() as db:
        db.get(Class, cid).ends_at = NOW - timedelta(minutes=1)
    assert client.put(f"{URL}/{cid}", json=edit(title="[TEST] Mới", capacity=5)).status_code == 409


def test_update_class_rejects_stale_settings_from_another_tab(api):
    client, _ = api
    cid = client.post(URL, json=SETUP).json()["id"]
    # Tab A đổi tên; tab B mở từ trước chỉ đổi sĩ số nhưng vẫn mang tên cũ.
    assert client.put(f"{URL}/{cid}", json=edit(title="[TEST] Toán 12A mới", capacity=32)).status_code == 204
    stale = client.put(f"{URL}/{cid}", json=edit(title="[TEST] Toán 12A", capacity=40))
    assert stale.status_code == 409 and "nơi khác" in stale.json()["detail"]
    # Tab A gửi lại đúng thay đổi đã lưu vẫn thành công.
    assert client.put(f"{URL}/{cid}", json=edit(title="[TEST] Toán 12A mới", capacity=32)).status_code == 204
    row = next(row for row in client.get(URL).json() if row["id"] == cid)
    assert (row["name"], row["capacity"]) == ("[TEST] Toán 12A mới", 32)
    assert client.put(f"{URL}/{cid}", json={"title": "X", "capacity": 5}).status_code == 422


def add_student(db, uid, class_id, **enrollment):
    db.add(User(id=uid, full_name=f"[TEST] {uid}", role=UserRole.STUDENT, phone_number=str(uid), hashed_password="unused"))
    db.flush()
    db.add(Student(user_id=uid, grade=12))
    db.flush()
    db.add(ClassEnrollment(student_id=uid, class_id=class_id, starts_at=NOW - timedelta(days=1), **enrollment))


def two_classes(client):
    first = client.post(URL, json=SETUP).json()["id"]
    second = client.post(URL, json=dict(SETUP, title="[TEST] Toán 12B", first_date="2027-01-05", last_date="2027-01-31",
                                        weekly_slots=[dict(weekday=2, shift="afternoon"), dict(weekday=3, shift="evening")])).json()["id"]
    return first, second


def session_ids(client, class_id):
    return [row["id"] for row in client.get(f"{URL}/{class_id}/attendance/sessions").json()["sessions"]]


def test_end_class_cancels_upcoming_and_releases_students(api, monkeypatch):
    client, factory = api
    ending, other = two_classes(client)
    mine, theirs = session_ids(client, ending), session_ids(client, other)
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=ending, starts_at=NOW - timedelta(days=1)))
        add_student(db, 3, other)
        add_student(db, 4, ending, ends_at=NOW)  # Rời lớp từ trước, không tính vào danh sách lúc kết thúc.
        db.add(SessionAttendance(session_id=mine[0], student_id=2))
        # Em lớp kia đổi sang lớp này, và em lớp này đổi sang lớp kia.
        db.add(SessionsTransfer(student_id=3, original_session_id=theirs[1], replacement_sessions_id=mine[1]))
        db.add(SessionsTransfer(student_id=2, original_session_id=mine[2], replacement_sessions_id=theirs[2]))

    url = f"{URL}/{ending}/end"
    assert client.put(url, headers=auth(2)).status_code == 403
    assert client.put(f"{URL}/999/end").status_code == 404
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 4, 8))
    live = client.put(url)
    assert live.status_code == 409 and "đang có buổi học" in live.json()["detail"]

    end = datetime(2027, 1, 4, 12, 0, 0, 900_000)
    monkeypatch.setattr(clock, "center_local_now", lambda: end)
    assert client.put(url).json() == {"cancelled_sessions": 3, "released_students": 1, "returned_transfers": 1}
    assert client.put(url).json() == {"cancelled_sessions": 0, "released_students": 0, "returned_transfers": 0}

    rows = client.get(URL).json()
    assert [row["id"] for row in rows] == [other, ending]
    assert (rows[1]["status"], rows[1]["students"], rows[1]["lessons"]) == ("ended", 1, 1)
    # Lớp cũ vẫn xem lại được; em được xếp vào lớp khác ngay.
    assert [row["id"] for row in client.get(f"{URL}/{ending}/students").json()["members"]] == [2]
    assert [row["full_name"] for row in client.get(f"{URL}/{ending}/grades").json()["students"]] == ["[TEST]"]
    candidates = client.get(f"{URL}/{other}/students").json()["candidates"]
    assert [(row["student_id"], row["version"]) for row in candidates if row["student_id"] == 2] == [(2, 1)]
    with factory() as db:
        assert db.get(SessionAttendance, (mine[0], 2)) is not None
        assert all(row.superseded_at is not None for row in db.scalars(select(SessionsTransfer)))
        assert {db.get(ClassSession, sid).status for sid in theirs} == {"scheduled"}

    # Không gợi ý và không cho dạy bù trong lớp đã kết thúc; tên lớp dùng lại được.
    assert client.get(f"/teacher/sessions/cancelled?class_id={ending}").json() == []
    makeup = client.post(f"/teacher/sessions/{mine[1]}/makeup", json=dict(target_date="2027-01-20", target_shift="morning"))
    assert makeup.status_code == 409 and "kết thúc" in makeup.json()["detail"]
    assert client.post(URL, json=dict(SETUP, first_date="2027-01-11", last_date=None)).status_code == 201


def test_end_class_rejects_upcoming_session_with_attendance(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    with factory.begin() as db:
        db.add(SessionAttendance(session_id=session_ids(client, cid)[0], student_id=2))
    assert client.put(f"{URL}/{cid}/end").status_code == 409
    assert client.get(URL).json()[0]["status"] == "upcoming"


def test_sweep_releases_students_of_expired_class(api, monkeypatch):
    client, factory = api
    from scripts import (
        sweep_attempts,  # Script chạy riêng nên phải có test để bắt import hỏng.
    )

    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
    revisions = []
    monkeypatch.setattr(sweep_attempts, "publish", revisions.append)
    ending, other = two_classes(client)
    last = session_ids(client, ending)[-1]
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=ending, starts_at=NOW - timedelta(days=1)))
        add_student(db, 3, other)
        # Buổi cuối đã dời ra sau ngày kết thúc lớp (14/01).
        db.get(ClassSession, last).starts_at = datetime(2027, 1, 16, 7, 30)
        db.get(ClassSession, last).ends_at = datetime(2027, 1, 16, 10, 30)
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 15, 8))
    assert sweep_attempts.release_expired_classes_once() == 0
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 16, 11))
    assert sweep_attempts.release_expired_classes_once() == 1
    assert sweep_attempts.release_expired_classes_once() == 0
    assert revisions == [("classes", "schedule", "roster", "directory", "reports")]
    with factory() as db:
        rows = {row.student_id: row.ends_at for row in db.scalars(select(ClassEnrollment))}
        assert rows == {2: datetime(2027, 1, 16, 10, 30), 3: None}
        assert db.get(Student, 2).enrollment_version == 1
    assert [row["id"] for row in client.get(f"{URL}/{ending}/students").json()["members"]] == [2]
    assert 2 in {row["student_id"] for row in client.get(f"{URL}/{other}/students").json()["candidates"]}


def test_sweep_publishes_released_class_before_next_commit_fails(api, monkeypatch):
    from scripts import sweep_attempts

    client, factory = api
    first, second = two_classes(client)
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=first, starts_at=NOW))
        add_student(db, 3, second)
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 2, 1))
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
    changes = []
    topics = ("classes", "schedule", "roster", "directory", "reports")
    monkeypatch.setattr(sweep_attempts, "publish", changes.append)

    def fail_second(db):
        if any(isinstance(row, ClassEnrollment) and row.class_id == second for row in db.dirty):
            assert changes == [topics]
            raise RuntimeError("second class")

    event.listen(factory, "before_commit", fail_second)
    try:
        with pytest.raises(RuntimeError, match="second class"):
            sweep_attempts.release_expired_classes_once()
    finally:
        event.remove(factory, "before_commit", fail_second)
    assert changes == [topics]
    with factory() as db:
        assert db.get(Student, 2).enrollment_version == 1
        assert db.get(Student, 3).enrollment_version == 0
    assert sweep_attempts.release_expired_classes_once() == 1
    assert sweep_attempts.release_expired_classes_once() == 0
    assert changes == [topics, topics]


def fixed_slot(session, weekday, shift):
    return {"expected_time": {"starts_at": session["starts_at"][:19], "ends_at": session["ends_at"][:19]},
            "target_weekday": weekday, "target_shift": shift}


def test_change_fixed_slot_from_chosen_week(api, monkeypatch):
    client, factory = api

    def lessons(class_id):
        return client.get(f"{URL}/{class_id}/attendance/sessions").json()["sessions"]

    # Sáng thứ 2 và tối thứ 5, từ 04/01 đến 28/01.
    cid = client.post(URL, json=dict(SETUP, last_date="2027-01-28")).json()["id"]
    sessions = lessons(cid)
    other = client.post(URL, json=dict(SETUP, title="[TEST] 12B", first_date="2027-01-27", last_date="2027-01-27",
                                       weekly_slots=[dict(weekday=3, shift="afternoon")])).json()["id"]
    with factory.begin() as db:  # Buổi tối 21/01 đã dời lẻ sang thứ 6: không còn theo lịch cố định.
        moved = db.get(ClassSession, sessions[5]["id"])
        moved.starts_at, moved.ends_at = datetime(2027, 1, 22, 18), datetime(2027, 1, 22, 21)

    chosen = sessions[3]  # Tối thứ 5, 14/01.
    url = f"/teacher/sessions/{chosen['id']}/fixed-slot"
    assert client.put(url, headers=auth(2), json=fixed_slot(chosen, 0, "morning")).status_code == 403
    assert client.put(url, json=fixed_slot(chosen, 7, "morning")).status_code == 422
    busy = client.put(url, json=fixed_slot(chosen, 3, "afternoon"))
    assert busy.status_code == 409 and "27/01/2027" in busy.json()["detail"]
    assert lessons(cid)[3]["starts_at"] == chosen["starts_at"]  # Trùng một ngày thì không buổi nào đổi.
    assert client.put(url, json=fixed_slot(sessions[1], 0, "morning")).status_code == 409  # Giờ cô thấy đã cũ.

    # Sang sáng Chủ nhật: tuần tính từ thứ 2 nên là 17/01 và 31/01.
    assert client.put(url, json=fixed_slot(chosen, 0, "morning")).json() == {"changed_sessions": 2}
    assert client.put(url, json=fixed_slot(chosen, 0, "morning")).json() == {"changed_sessions": 0}
    rows = sorted(lessons(cid), key=lambda row: row["starts_at"])
    assert [row["starts_at"][:16] for row in rows] == [
        "2027-01-04T07:30", "2027-01-07T18:00", "2027-01-11T07:30", "2027-01-17T07:30",
        "2027-01-18T07:30", "2027-01-22T18:00", "2027-01-25T07:30", "2027-01-31T07:30",
    ]
    assert [row["teaching_week"] for row in rows] == list(range(1, 9))
    with factory() as db:
        # Buổi cuối ra sau ngày kết thúc cũ (28/01) nên lớp kéo dài theo; lớp kia không đổi.
        assert db.get(Class, cid).ends_at == datetime(2027, 1, 31, 23, 59, 59)
        assert db.get(Class, other).ends_at == datetime(2027, 1, 27, 23, 59, 59)

    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 20, 8))
    past = client.put(f"/teacher/sessions/{rows[5]['id']}/fixed-slot", json=fixed_slot(rows[5], 1, "morning"))
    assert past.status_code == 409 and "đã qua" in past.json()["detail"]


def test_add_sessions_continues_numbering_and_extends_class(api, monkeypatch):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]  # Bốn buổi, buổi cuối tối 14/01.
    url = f"{URL}/{cid}/sessions"
    with factory.begin() as db:  # Buổi 4 đã nghỉ: số 4 vẫn để dành cho buổi bù.
        db.scalars(select(ClassSession).order_by(ClassSession.starts_at.desc())).first().status = "cancelled"
    more = dict(first_date="2027-01-18", last_date="2027-01-28", weekly_slots=SETUP["weekly_slots"])
    assert client.post(url, headers=auth(2), json=more).status_code == 403
    assert client.post(f"{URL}/999/sessions", json=more).status_code == 404
    assert client.post(url, json=dict(more, first_date="2027-01-19")).status_code == 422
    early = client.post(url, json=dict(first_date="2027-01-08", weekly_slots=[dict(weekday=5, shift="morning")]))
    assert early.status_code == 422 and "11/01/2027" in early.json()["detail"]

    other = dict(SETUP, title="[TEST] 12B", first_date="2027-01-28", last_date=None,
                 weekly_slots=[dict(weekday=4, shift="evening")])
    other_id = client.post(URL, json=other).json()["id"]
    busy = client.post(url, json=more)
    assert busy.status_code == 409 and "28/01/2027" in busy.json()["detail"]
    assert client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"][-1]["teaching_week"] == 3

    more["last_date"] = "2027-01-25"
    assert client.post(url, json=more).json() == {"added_sessions": 3}
    assert client.post(url, json=more).json() == {"added_sessions": 0}  # Mất phản hồi rồi gửi lại.
    rows = client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"]
    assert [(row["teaching_week"], row["starts_at"][:16]) for row in rows[3:]] == [
        (5, "2027-01-18T07:30"), (6, "2027-01-21T18:00"), (7, "2027-01-25T07:30"),
    ]
    single = dict(first_date="2027-02-04", weekly_slots=[dict(weekday=4, shift="evening")])
    assert client.post(f"{URL}/{other_id}/sessions", json=single).json() == {"added_sessions": 1}
    with factory() as db:
        assert db.get(Class, cid).ends_at == datetime(2027, 1, 25, 23, 59, 59)
        assert db.get(Class, other_id).ends_at is None  # Lớp chưa đặt ngày kết thúc thì vẫn để mở.

    assert client.put(f"{URL}/{cid}/end").status_code == 200
    late = dict(first_date="2027-03-01", weekly_slots=[dict(weekday=1, shift="morning")])
    assert client.post(url, json=late).status_code == 409


def test_correct_grade_only_when_student_has_no_class(api):
    client, factory = api
    url = "/teacher/students/2/enrollment"
    with factory.begin() as db:
        db.add(Class(id=1, name="[TEST] 12A", grade=12, default_capacity=5, starts_at=NOW - timedelta(days=90)))
        db.get(Student, 2).promoted_at = NOW - timedelta(days=1)

    def send(**data):
        options = client.get(url).json()
        return client.post(url, json=dict(version=options["version"],
                                          enrollment_id=options["permanent"]["current_enrollment_id"], **data))

    assert send(action="assign", class_id=1).status_code == 204
    blocked = send(action="correct_grade", grade=11)
    assert blocked.status_code == 409 and "rời lớp" in blocked.json()["detail"]
    assert send(action="leave").status_code == 204
    for invalid in (dict(action="correct_grade"), dict(action="correct_grade", grade=9), dict(action="leave", grade=11)):
        assert send(**invalid).status_code == 422
    stale = client.get(url).json()["version"]
    assert send(action="correct_grade", grade=11).status_code == 204
    assert client.post(url, json=dict(action="correct_grade", grade=10, version=stale, enrollment_id=None)).status_code == 409
    options = client.get(url).json()
    assert options["grade"] == 11 and options["permanent"]["options"] == []
    with factory() as db:
        assert db.get(Student, 2).promoted_at == NOW - timedelta(days=1)
    student, = client.get(f"{URL}/promotion").json()["students"]
    assert student["status"] == "promoted"


def test_directory_query_count_does_not_grow_with_unclosed_sessions(api, sqlite_engine):
    client, factory = api
    with factory.begin() as db:
        db.add(Class(id=1, name="[TEST] 12A", grade=12, default_capacity=5, starts_at=NOW - timedelta(days=90)))
        db.flush()
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=NOW - timedelta(days=80)))

    def add(first, last):
        with factory.begin() as db:
            for week in range(first, last):
                start = NOW - timedelta(days=60 - week)
                db.add(ClassSession(class_id=1, topic="[TEST]", teaching_week=week, starts_at=start,
                                    ends_at=start + timedelta(hours=3)))

    def measure():
        statements = []
        listener = lambda conn, cursor, statement, *_: statements.append(statement)
        event.listen(sqlite_engine, "before_cursor_execute", listener)
        try:
            row, = client.get("/teacher/students").json()
        finally:
            event.remove(sqlite_engine, "before_cursor_execute", listener)
        return len(statements), row["attendance"]["absent"]

    add(1, 3)
    few, absent = measure()
    assert absent == 2
    add(3, 27)
    assert measure() == (few, 26)
