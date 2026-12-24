from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select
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


def test_archive_keeps_past_members_and_separates_classes(api):
    client, factory = api
    url = "/teacher/archive"
    for uid in (2, 99):
        assert client.get(url, headers=auth(uid)).status_code == 403
    with factory.begin() as db:
        db.add(User(id=4, full_name="Admin", role=UserRole.ADMIN, phone_number="4", hashed_password="unused",
                    must_change_password=False))
        for cid, grade in [(1, 11), (2, 12), (3, 12)]:
            start = NOW - timedelta(days=600 - cid * 150)
            end = start + timedelta(days=120)
            db.add(Class(id=cid, name="A1", grade=grade, starts_at=start, ends_at=end))
            db.flush()
            db.add(ClassEnrollment(class_id=cid, student_id=2, starts_at=start,
                                   ends_at=end if cid != 1 else end - timedelta(days=2)))
            db.add(ClassSession(id=cid, class_id=cid, topic="Bài 1", starts_at=start,
                                ends_at=NOW + timedelta(days=1) if cid == 3 else start + timedelta(hours=2)))
            db.flush()
            db.add(SessionAttendance(session_id=cid, student_id=2))
        db.add(ClassSession(class_id=2, topic="Nghỉ", starts_at=start, ends_at=end, status="cancelled"))
        db.get(User, 2).is_active = False
    response = client.get(url)
    assert response.status_code == 200 and "no-store" in response.headers["cache-control"]
    recent, earlier = response.json()
    admin = client.get(url, headers=auth(4))
    assert admin.status_code == 200 and admin.json() == response.json()
    assert (recent["id"], recent["size"], recent["lessons"], recent["attendance"]) == (2, 1, 1, 100)
    assert earlier["size"] == 0 and earlier["students"][0]["id"] == 2
    assert earlier['students'][0]['attendance'] == 100


def test_archive_actions_and_history(api, monkeypatch):
    monkeypatch.setattr("app.modules.students.teacher.enrollment.service.center_local_now", lambda: NOW)
    client, factory = api
    students = "/teacher/archive/students"
    start = NOW - timedelta(days=20)
    with factory.begin() as db:
        db.add(User(id=4, full_name="Admin", role=UserRole.ADMIN, phone_number="4",
                    hashed_password="unused", must_change_password=False))
        db.add(Class(id=1, name="12A", grade=12, starts_at=start, ends_at=NOW - timedelta(days=2)))
        db.add(Class(id=2, name="12B", grade=12, starts_at=start, default_capacity=10))
        db.flush()
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=start, ends_at=NOW - timedelta(days=2)))
        for i in (1, 2):
            day = start + timedelta(days=7 * (i - 1))
            db.add(ClassSession(id=i, class_id=1, teaching_week=i, topic="Test",
                                starts_at=day, ends_at=day + timedelta(hours=1)))
        db.flush()
        db.add(SessionAttendance(session_id=1, student_id=2))
        db.get(User, 2).is_active = False
    for uid in (2, 99):
        assert client.get(students, headers=auth(uid)).status_code == 403
        assert client.post(students + "/2/unlock?version=0", headers=auth(uid)).status_code == 403
    assert client.get("/teacher/archive").json()[0]["attendance"] == 50
    pupil, = client.get(students).json()
    assert pupil["finished"] and pupil["locked"]
    path = students + "/2/enrollment"
    data = dict(action="assign", class_id=2, enrollment_id=None, version=0)
    assert client.post(path, json=data).status_code == 409
    assert client.post(students + "/2/unlock?version=0").status_code == 204
    assert client.post(students + "/2/unlock?version=0").status_code == 409
    assert client.get(path, headers=auth(4)).json()["finished"]
    assert client.post(path, headers=auth(4), json=data).status_code == 204
    assert client.post(path, json=data).status_code == 409
    assert client.get(students).json() == []
    assert client.get("/teacher/archive").json()[0]["students"][0]["id"] == 2
    assert client.post("/admin/accounts/2/promote?version=1&enrollment_version=1", headers=auth(4)).status_code == 409


def test_archive_withdrawn_without_class_and_promotion(api):
    from app.models.exam_paper import ExamPaper

    client, factory = api
    students = "/teacher/archive/students"
    with factory.begin() as db:
        db.add(User(id=4, full_name="Admin", role=UserRole.ADMIN, phone_number="4",
                    hashed_password="unused", must_change_password=False))
        db.get(Student, 2).withdrawn_at = NOW - timedelta(days=1)
        db.add(ExamPaper(id=5, created_by=2, title="Private", kind="structured", structure={},
                         visibility="bank", structure_hash="abc", created_at=NOW))
    pupil, = client.get(students).json()
    assert pupil["withdrawn"] and not pupil["current"]
    url = "/admin/accounts/2/promote?version=0&enrollment_version=0"
    assert client.post(url).status_code == 403
    assert client.post(url, headers=auth(99)).status_code == 403
    result = client.post(url, headers=auth(4))
    assert result.status_code == 200 and result.json()["temporary_password"]
    assert client.post(url, headers=auth(4)).status_code == 409
    assert client.post(students + "/2/unlock?version=1", headers=auth(4)).status_code == 403
    assert client.get(students).json() == []
    assert client.get("/teacher/students").json() == []
    assert client.get("/teacher/students/2/account").status_code == 404
    assert client.get(students + "/2/enrollment").status_code == 404
    with factory() as db:
        staff = db.get(User, result.json()["id"])
        assert staff.role == UserRole.TEACHING_ASSISTANT and staff.phone_number == "2"
        assert staff.must_change_password and staff.is_active and staff.id != 2
        assert not db.get(User, 2).is_active and db.get(User, 2).access_version == 1
        assert db.get(ExamPaper, 5).created_by == 2


def test_archive_resume_and_exclude_empty_enrollment(api):
    client, factory = api
    with factory.begin() as db:
        start = NOW - timedelta(days=10)
        db.add(Class(id=1, name="12A", grade=12, starts_at=start, ends_at=NOW - timedelta(days=2)))
        db.flush()
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=start, ends_at=start))
        db.get(Student, 2).withdrawn_at = NOW - timedelta(days=1)
    assert client.get("/teacher/archive").json()[0]["students"] == []
    data = dict(action="resume", enrollment_id=None, version=0)
    assert client.post("/teacher/archive/students/2/enrollment", json=data).status_code == 204
    assert client.get("/teacher/archive/students").json() == []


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
    dict(last_date="9999-12-31"), dict(first_date="2029-01-08", last_date=None),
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
    assert client.put(url).status_code == 409  # Older tab must not silently close a populated class.
    payload = dict(reason="merge", revision=client.get(url + "-preview").json()["revision"],
                   decisions=[dict(id=2, outcome="unplaced")])
    assert client.put(url, json=payload).json() == {"cancelled_sessions": 3, "released_students": 1, "returned_transfers": 1}
    assert client.put(url).json() == {"cancelled_sessions": 0, "released_students": 0, "returned_transfers": 0}

    rows = client.get(URL).json()
    assert [row["id"] for row in rows] == [other, ending]
    assert (rows[1]["status"], rows[1]["students"], rows[1]["lessons"]) == ("ended", 1, 1)
    # Lớp cũ vẫn xem lại được; em được xếp vào lớp khác ngay.
    assert [row["id"] for row in client.get(f"{URL}/{ending}/students").json()["members"]] == [2]
    assert [row["full_name"] for row in client.get(f"{URL}/{ending}/grades").json()["students"]] == ["[TEST]"]
    # B04: dòng xếp lớp bắt đầu sau giờ kết thúc không làm tăng sĩ số lịch sử khi tới ngày bắt đầu.
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=4, class_id=ending, starts_at=end + timedelta(hours=1)))
    monkeypatch.setattr(clock, "center_local_now", lambda: end + timedelta(days=2))
    assert [row["students"] for row in client.get(URL).json() if row["id"] == ending] == [1]
    assert [row["id"] for row in client.get(f"{URL}/{ending}/students").json()["members"]] == [2]
    with factory.begin() as db:
        db.execute(delete(ClassEnrollment).where(ClassEnrollment.student_id == 4, ClassEnrollment.class_id == ending,
                                                 ClassEnrollment.starts_at > end))
    monkeypatch.setattr(clock, "center_local_now", lambda: end)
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
    busy = client.put(url, json=fixed_slot(chosen, 3, "afternoon"))  # Trùng lớp 12B ngày 27/01: hỏi có tráo không.
    assert busy.status_code == 409 and busy.json()["detail"]["code"] == "FIXED_SLOT_TAKEN"
    assert busy.json()["detail"]["other"] == {"class_id": other, "class_name": "[TEST] 12B",
                                              "sessions": 1, "first_date": "2027-01-27"}
    assert lessons(cid)[3]["starts_at"] == chosen["starts_at"]  # Chưa xác nhận tráo thì không buổi nào đổi.
    assert client.put(url, json=fixed_slot(sessions[1], 0, "morning")).status_code == 409  # Giờ cô thấy đã cũ.

    # Sang sáng Chủ nhật: tuần tính từ thứ 2 nên là 17/01 và 31/01.
    assert client.put(url, json=fixed_slot(chosen, 0, "morning")).json() == {"changed_sessions": 2, "swapped_sessions": 0}
    assert client.put(url, json=fixed_slot(chosen, 0, "morning")).json() == {"changed_sessions": 0, "swapped_sessions": 0}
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


def test_reordered_lessons_keep_the_fixed_pattern_of_their_slots(api):
    from app.modules.classes.teacher.weekly.service import _patterns

    client, factory = api
    # Sáng thứ 2 và tối thứ 5; đổi thứ 2 sang thứ 7 nên hai buổi trong tuần đảo thứ tự.
    cid = client.post(URL, json=dict(SETUP, last_date="2027-01-28")).json()["id"]

    def lessons():
        rows = client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"]
        return sorted(rows, key=lambda row: row["starts_at"])

    def patterns():
        with factory() as db:
            rows = db.scalars(select(ClassSession).where(ClassSession.class_id == cid)).all()
            return {key: len(items) for key, items in _patterns(rows, clock.center_local_now()).items()}

    total = len(lessons())
    first = lessons()[0]
    url = f"/teacher/sessions/{first['id']}/fixed-slot"
    moved = client.put(url, json=fixed_slot(first, 6, "morning")).json()["changed_sessions"]
    assert patterns() == {"4:evening": total - moved, "6:morning": moved}
    # Đổi tiếp vẫn dời cả chuỗi.
    again = next(row for row in lessons() if datetime.fromisoformat(row["starts_at"]).weekday() == 5)
    assert client.put(f"/teacher/sessions/{again['id']}/fixed-slot",
                      json=fixed_slot(again, 2, "morning")).json()["changed_sessions"] == moved
    # Dời riêng một buổi vượt qua buổi khác: chỉ mất đúng một khung cố định.
    before = patterns()
    single = lessons()[0]
    response = client.put(f"/teacher/sessions/{single['id']}/move", json={
        "expected_time": {"starts_at": single["starts_at"][:19], "ends_at": single["ends_at"][:19]},
        "target_date": "2027-01-29", "target_shift": "afternoon"})
    assert response.status_code < 300, response.text
    assert sum(patterns().values()) == sum(before.values()) - 1


@pytest.mark.parametrize("blocker", [None, "attendance", "third_class", "two_classes"])
def test_change_fixed_slot_swaps_with_other_class(api, blocker):
    client, factory = api

    def starts(class_id):
        return [row["starts_at"][:16] for row in client.get(f"{URL}/{class_id}/attendance/sessions").json()["sessions"]]

    cid = client.post(URL, json=dict(SETUP, last_date="2027-01-28")).json()["id"]  # Thứ 2 sáng, thứ 5 tối.
    chosen = client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"][3]  # Tối thứ 5, 14/01.
    other = client.post(URL, json=dict(SETUP, title="[TEST] 12B", first_date="2027-01-20", last_date="2027-02-10",
                                       weekly_slots=[dict(weekday=3, shift="afternoon")])).json()["id"]
    other_before = starts(other)
    if blocker == "attendance":
        with factory.begin() as db:
            lesson = db.scalars(select(ClassSession).where(ClassSession.class_id == other)
                                .order_by(ClassSession.starts_at)).all()[1]
            db.add(SessionAttendance(session_id=lesson.id, student_id=2))
    elif blocker == "third_class":  # Khung cũ tuần 01/02 đã có lớp thứ ba.
        client.post(URL, json=dict(SETUP, title="[TEST] 12C", first_date="2027-02-04", last_date="2027-02-04",
                                   weekly_slots=[dict(weekday=4, shift="evening")]))
    elif blocker == "two_classes":  # Khung mới tuần 11/01 là của lớp khác 12B.
        client.post(URL, json=dict(SETUP, title="[TEST] 12D", first_date="2027-01-13", last_date="2027-01-13",
                                   weekly_slots=[dict(weekday=3, shift="afternoon")]))

    url = f"/teacher/sessions/{chosen['id']}/fixed-slot"
    body = fixed_slot(chosen, 3, "afternoon")
    ours_before = starts(cid)
    asked = client.put(url, json=body)
    assert asked.status_code == 409
    if blocker is None:
        assert asked.json()["detail"]["other"] == {"class_id": other, "class_name": "[TEST] 12B",
                                                   "sessions": 4, "first_date": "2027-01-20"}
        assert client.put(url, json=dict(body, swap_with_class_id=other + 100)).json()["detail"]["code"] == "FIXED_SLOT_TAKEN"
        assert starts(cid) == ours_before and starts(other) == other_before
        done = client.put(url, json=dict(body, swap_with_class_id=other))
        assert done.json() == {"changed_sessions": 3, "swapped_sessions": 4}
        assert client.put(url, json=dict(body, swap_with_class_id=other)).json()["changed_sessions"] == 0
        assert starts(cid) == ["2027-01-04T07:30", "2027-01-07T18:00", "2027-01-11T07:30", "2027-01-13T14:00",
                               "2027-01-18T07:30", "2027-01-20T14:00", "2027-01-25T07:30", "2027-01-27T14:00"]
        # Lịch cố định của 12B chuyển sang tối thứ 5 từ tuần 18/01, kể cả các tuần sau khi lớp kia đã hết.
        assert starts(other) == ["2027-01-21T18:00", "2027-01-28T18:00", "2027-02-04T18:00", "2027-02-11T18:00"]
        with factory() as db:
            assert {row.schedule_kind for row in db.scalars(
                select(ClassSession).where(ClassSession.class_id == other))} == {"weekly"}
            assert db.get(Class, other).ends_at == datetime(2027, 2, 11, 23, 59, 59)
        return

    detail = asked.json()["detail"]
    assert isinstance(detail, str)
    if blocker == "attendance":
        assert "Không tráo được" in detail and "27/01/2027" in detail
    elif blocker == "third_class":
        assert "Không tráo được" in detail and "03/02/2027" in detail
    else:
        assert "trùng giờ với buổi dạy khác" in detail
    assert client.put(url, json=dict(body, swap_with_class_id=other)).status_code == 409
    assert starts(cid) == ours_before and starts(other) == other_before


def test_add_sessions_continues_numbering_and_extends_class(api, monkeypatch):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]  # Bốn buổi, buổi cuối tối 14/01.
    url = f"{URL}/{cid}/sessions"
    with factory.begin() as db:  # Buổi 4 đã nghỉ: số 4 vẫn để dành cho buổi bù.
        db.scalars(select(ClassSession).order_by(ClassSession.starts_at.desc())).first().status = "cancelled"
    more = dict(first_date="2027-01-18", last_date="2027-01-28", weekly_slots=SETUP["weekly_slots"], request_id=str(uuid4()))
    assert client.post(url, headers=auth(2), json=more).status_code == 403
    assert client.post(f"{URL}/999/sessions", json=more).status_code == 404
    assert client.post(url, json=dict(more, first_date="2027-01-19")).status_code == 422
    early = client.post(url, json=dict(first_date="2027-01-08", weekly_slots=[dict(weekday=5, shift="morning")],
                                       request_id=str(uuid4())))
    assert early.status_code == 422 and "11/01/2027" in early.json()["detail"]

    other = dict(SETUP, title="[TEST] 12B", first_date="2027-01-28", last_date=None,
                 weekly_slots=[dict(weekday=4, shift="evening")])
    other_id = client.post(URL, json=other).json()["id"]
    busy = client.post(url, json=more)
    assert busy.status_code == 409 and "28/01/2027" in busy.json()["detail"]
    assert client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"][-1]["teaching_week"] == 3

    more["last_date"] = "2027-01-25"
    assert client.post(url, json=more).json() == {"added_sessions": 3}
    assert client.post(url, json=more).json() == {"added_sessions": 3}  # Mất phản hồi rồi gửi lại.
    assert client.post(url, json=dict(more, request_id=str(uuid4()))).json() == {"added_sessions": 0}
    rows = client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"]
    assert [(row["teaching_week"], row["starts_at"][:16]) for row in rows[3:]] == [
        (5, "2027-01-18T07:30"), (6, "2027-01-21T18:00"), (7, "2027-01-25T07:30"),
    ]
    single = dict(first_date="2027-02-04", weekly_slots=[dict(weekday=4, shift="evening")], request_id=str(uuid4()))
    assert client.post(f"{URL}/{other_id}/sessions", json=single).json() == {"added_sessions": 1}
    with factory() as db:
        assert db.get(Class, cid).ends_at == datetime(2027, 1, 25, 23, 59, 59)
        assert db.get(Class, other_id).ends_at is None  # Lớp chưa đặt ngày kết thúc thì vẫn để mở.

    assert client.put(f"{URL}/{cid}/end").status_code == 200
    late = dict(first_date="2027-03-01", weekly_slots=[dict(weekday=1, shift="morning")], request_id=str(uuid4()))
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


def test_click_free_slot_inserts_only_one_and_preserves_existing_lessons(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/sessions/insert"
    options = URL + "/slot/options"
    slot = dict(day="2027-01-06", shift="afternoon")
    body = dict(**slot, expected_week=2, shifts_later=True, request_id=str(uuid4()))
    assert client.get(options, headers=auth(2), params=slot).status_code == 403
    assert client.post(path, headers=auth(2), json=body).status_code == 403
    # Trợ giảng phụ trách lớp thấy lựa chọn của lớp mình như giáo viên.
    assert [o["id"] for o in client.get(options, headers=auth(99), params=slot).json()] == [cid]
    choice, = client.get(options, params=slot).json()
    assert (choice["id"], choice["week"], choice["shifts_later"]) == (cid, 2, True)
    assert client.post(path, json=dict(body, expected_week=3)).status_code == 409
    assert client.post(path, json=dict(body, day="2027-01-01", shift="morning")).status_code == 422
    assert client.get(options, params=dict(day="2027-01-07", shift="evening")).status_code == 409
    with factory.begin() as db:
        rows = db.query(ClassSession).order_by(ClassSession.starts_at).all()
        rows[1].topic = "Đạo hàm"
        before = [(s.id, s.starts_at, s.ends_at) for s in rows]
    assert client.post(path, json=body).json() == {"added_sessions": 1}
    assert client.post(path, json=body).json() == {"added_sessions": 1}  # Gửi lại cùng mã.
    assert client.post(path, json=dict(body, request_id=str(uuid4()))).json() == {"added_sessions": 0}
    assert client.get(options, params=slot).status_code == 409
    with factory() as db:
        rows = db.query(ClassSession).order_by(ClassSession.starts_at).all()
        assert [s.teaching_week for s in rows] == [1, 2, 3, 4, 5]
        added = rows.pop(1)
        assert added.starts_at == datetime(2027, 1, 6, 14) and added.ends_at == datetime(2027, 1, 6, 17)
        assert [(s.id, s.starts_at, s.ends_at) for s in rows] == before
        assert added.topic == "Đạo hàm"
        assert rows[1].topic == "Chưa cập nhật nội dung"
        assert db.get(Class, cid).assistant_id == 99
    assert client.post(path, json=dict(body, day="2027-01-08", request_id=str(uuid4()))).status_code == 409


def test_far_dates_never_stretch_the_class(api):
    # Hôm nay 01/01/2027: chỉ xếp tới 01/01/2029.
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    with factory() as db:
        ends_at = db.get(Class, cid).ends_at
        lesson = db.scalars(select(ClassSession).order_by(ClassSession.starts_at)).first()
        expected = dict(starts_at=lesson.starts_at.isoformat(), ends_at=lesson.ends_at.isoformat())
    far = client.post(f"{URL}/{cid}/sessions", json=dict(
        first_date="2029-01-02", weekly_slots=[dict(weekday=2, shift="morning")], request_id=str(uuid4())))
    assert far.status_code == 422 and "2 năm" in far.json()["detail"]
    assert client.post(f"{URL}/{cid}/sessions", json=dict(first_date="2027-02-01", last_date="2029-01-08",
        weekly_slots=[dict(weekday=1, shift="morning")], request_id=str(uuid4()))).status_code == 422
    assert client.post(f"{URL}/{cid}/sessions/insert", json=dict(day="2029-01-02", shift="morning",
        expected_week=5, shifts_later=False, request_id=str(uuid4()))).status_code == 422
    for day in ("9999-12-20", "2029-01-02"):
        moved = client.put(f"/teacher/sessions/{lesson.id}/move", json=dict(
            expected_time=expected, target_date=day, target_shift="morning"))
        assert moved.status_code == 422, moved.text
    assert client.put(f"/teacher/sessions/{lesson.id}/move", json=dict(
        expected_time=expected, target_date="2029-01-01", target_shift="morning")).status_code == 204
    with factory() as db:
        assert db.get(Class, cid).ends_at == datetime(2029, 1, 1, 23, 59, 59) != ends_at


def test_resent_insert_after_cancel_does_not_add_again(api):
    # P09: chèn 06/01, cho nghỉ lùi sang 13/01, gửi lại yêu cầu cũ: ca 06/01 trống nhưng không được thêm buổi nữa.
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    body = dict(day="2027-01-06", shift="afternoon", expected_week=2, shifts_later=True, request_id=str(uuid4()))
    assert client.post(f"{URL}/{cid}/sessions/insert", json=body).json() == {"added_sessions": 1}
    with factory() as db:
        added = db.scalars(select(ClassSession).where(ClassSession.starts_at == datetime(2027, 1, 6, 14))).one()
        before = db.query(ClassSession).count()
    expected = dict(starts_at="2027-01-06T14:00:00", ends_at="2027-01-06T17:00:00")
    assert client.put(f"/teacher/sessions/{added.id}/cancel", json=dict(expected_time=expected)).status_code == 200
    assert client.post(f"{URL}/{cid}/sessions/insert", json=body).json() == {"added_sessions": 1}
    more = dict(first_date="2027-02-01", weekly_slots=[dict(weekday=1, shift="morning")], request_id=str(uuid4()))
    assert client.post(f"{URL}/{cid}/sessions", json=more).json() == {"added_sessions": 1}
    with factory.begin() as db:
        appended = db.scalars(select(ClassSession).where(ClassSession.starts_at == datetime(2027, 2, 1, 7, 30))).one()
        appended.starts_at += timedelta(days=1)
        appended.ends_at += timedelta(days=1)
    assert client.post(f"{URL}/{cid}/sessions", json=more).json() == {"added_sessions": 1}
    with factory() as db:
        assert db.query(ClassSession).count() == before + 1
        assert db.scalar(select(ClassSession.starts_at).where(ClassSession.id == added.id)) == datetime(2027, 1, 13, 14)


def test_insert_keeps_cancelled_and_makeup_together_and_protects_transfers(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/sessions/insert"
    body = dict(day="2027-01-06", shift="morning", expected_week=2, shifts_later=True, request_id=str(uuid4()))
    with factory.begin() as db:
        first, second, third, last = db.query(ClassSession).order_by(ClassSession.starts_at).all()
        second.status = "cancelled"
        db.add(ClassSession(class_id=cid, teaching_week=2, topic="Học bù", makeup_for_session_id=second.id,
                            starts_at=datetime(2027, 1, 8, 14), ends_at=datetime(2027, 1, 8, 17)))
        db.add(SessionsTransfer(student_id=2, original_session_id=third.id, replacement_sessions_id=last.id))
    assert client.post(path, json=body).status_code == 409
    with factory.begin() as db:
        db.query(SessionsTransfer).one().superseded_at = NOW
    assert client.post(path, json=body).json() == {"added_sessions": 1}
    with factory() as db:
        assert [s.teaching_week for s in db.query(ClassSession).order_by(ClassSession.starts_at)] == [1, 2, 3, 3, 4, 5]


def test_insert_notice_is_atomic_and_only_goes_to_the_new_lesson_roster(api, monkeypatch):
    from app.models.notification import Notification
    from app.modules.notifications.repository import NotificationRepository

    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/sessions/insert"
    body = dict(day="2027-01-06", shift="afternoon", expected_week=2, shifts_later=True, request_id=str(uuid4()))
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=cid, starts_at=NOW))
        for uid in (3, 4, 5, 6):
            db.add(User(id=uid, full_name="Minh", role=UserRole.STUDENT, is_active=uid != 5,
                        phone_number=str(uid), hashed_password="unused", must_change_password=False))
            db.flush()
            db.add(Student(user_id=uid, grade=12))
            db.flush()
            if uid != 3:
                db.add(ClassEnrollment(student_id=uid, class_id=cid, starts_at=NOW,
                                       ends_at=datetime(2027, 1, 5) if uid == 4 else None))
        other = Class(name="12B", grade=12, starts_at=NOW)
        db.add(other)
        db.flush()
        db.add(ClassEnrollment(student_id=3, class_id=other.id, starts_at=NOW))
        attended = ClassSession(class_id=other.id, teaching_week=2, topic="Đạo hàm",
                                starts_at=NOW - timedelta(hours=4), ends_at=NOW - timedelta(hours=1))
        db.add(attended)
        db.flush()
        db.add(SessionAttendance(session_id=attended.id, student_id=6))

    def fail(*args):
        raise RuntimeError("notification failure")

    with monkeypatch.context() as patch:
        patch.setattr(NotificationRepository, "teacher_messages", fail)
        assert client.post(path, json=body).status_code == 500
    with factory() as db:
        assert db.query(ClassSession).filter_by(class_id=cid).count() == 4
        assert not db.scalar(select(Notification.id).where(Notification.user_id == 2))
    assert client.post(path, json=body).json()["added_sessions"] == 1
    assert client.post(path, json=body).json()["added_sessions"] == 1  # Gửi lại cùng mã không gửi thông báo lần nữa.
    with factory() as db:
        sid = db.scalar(select(ClassSession.id).where(ClassSession.class_id == cid, ClassSession.teaching_week == 2))
        rows = db.scalars(select(Notification).where(Notification.event_key == f"inserted-lesson:{sid}")).all()
        assert sorted(r.user_id for r in rows) == [2, 99]
    for uid, link in [(2, "/student-schedule?date=2027-01-06"),
                      (99, f"/teacher-schedule?session={sid}&date=2027-01-06")]:
        history = client.get("/notifications", headers=auth(uid)).json()
        notice, = [row for row in history["items"] if row["href"] == link]
        assert not notice["is_read"] and "Buổi 2" in notice["body"] and "14:00 – 17:00" in notice["body"]

def test_weekly_append_stops_at_two_years(api):
    client, _ = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/weekly"
    revision = client.get(path).json()["revision"]
    change = dict(mode="append", revision=revision, first="2027-01-15", last="2029-01-20",
                  slots=[dict(weekday=5, shift="afternoon")])
    far = client.post(path + "/preview", json=change)
    assert far.status_code == 422 and "2 năm" in far.json()["detail"]
    assert client.post(path + "/preview", json=dict(change, last="2028-12-29")).status_code == 200


def test_weekly_both_entry_points(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/weekly"
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=cid, starts_at=NOW))
    state = client.get(path).json()
    assert len(state["slots"]) == 2
    change = dict(mode="append", revision=state["revision"], first="2027-01-06", last="2027-01-14",
                  slots=[dict(weekday=3, shift="afternoon")])
    assert client.get(path, headers=auth(2)).status_code == 403
    assert client.put(path, headers=auth(2), json=change).status_code == 403
    assert client.get(path, headers=auth(99)).json() == state  # Trợ giảng phụ trách lớp.
    preview = client.post(path+"/preview", json=change)
    assert preview.json()["added"] == 2
    assert client.get(path).json() == state
    assert client.put(path, json=change).json() == preview.json()
    assert client.put(path, json=change).status_code == 409
    state = client.get(path).json()
    assert len(state["slots"]) == 3
    with factory() as db:
        rows = db.scalars(select(ClassSession).order_by(ClassSession.starts_at)).all()
        assert [r.teaching_week for r in rows] == list(range(1, 7))
        mid = rows[1].id
    slots = [{k: s[k] for k in ("weekday", "shift", "source")} for s in state["slots"]]
    slots[1]["weekday"] = 2
    change.update(mode="edit", revision=state["revision"], slots=slots, first="2027-01-04")
    result = client.put(path, json=change)
    assert result.json()["moved"] == 2, result.text
    with factory() as db:
        assert db.get(ClassSession, mid).starts_at == datetime(2027, 1, 5, 14)
    change.update(revision=client.get(path).json()["revision"], slots=slots[::2])
    result = client.put(path, json=change)
    assert result.json()["removed"] == 2, result.text
    assert len(client.get(path).json()["slots"]) == 2


def test_weekly_keeps_exceptions_and_rechecks_calendar(api):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/weekly"
    with factory.begin() as db:
        rows = db.scalars(select(ClassSession).order_by(ClassSession.starts_at)).all()
        rows[0].schedule_kind = "single"
        rows[1].schedule_kind = "exception"
        rows[2].makeup_for_session_id = rows[0].id
    state = client.get(path).json()
    assert state["exceptions"] == 3
    assert len(state["slots"]) == 1
    change = dict(mode="edit", first="2027-01-04", last="2027-01-14",
                  revision=state["revision"], slots=[])
    assert client.post(path+"/preview", json=change).json()["removed"] == 1
    change.update(mode="append", first="2027-01-06", slots=[dict(weekday=3, shift="afternoon")])
    assert client.post(path+"/preview", json=change).json()["added"] == 2
    other = dict(SETUP, title="11C", first_date="2027-01-13", weekly_slots=change["slots"])
    assert client.post(URL, json=other).status_code == 201
    conflict = client.put(path, json=change)
    assert conflict.status_code == 409 and "13/01" in conflict.text
    assert client.get(path).json() == state


def test_grade_topic_is_shared_with_existing_and_later_classes(api):
    client, factory = api
    first = client.post(URL, json=SETUP).json()["id"]
    def create(name, grade, shift):
        return client.post(URL, json=dict(SETUP, grade=grade, title=name,
            weekly_slots=[dict(weekday=1, shift=shift)])).json()["id"]
    second = create("12B", 12, "evening")
    with factory.begin() as db:
        a, b = db.scalars(select(ClassSession).where(ClassSession.teaching_week == 1)
                          .order_by(ClassSession.id)).all()
        a.topic, b.topic = "Cũ A", "Cũ B"
        sid, other = a.id, b.id
        db.add(Class(id=90, grade=12, name="Đã kết thúc", starts_at=NOW-timedelta(days=30), ends_at=NOW))
        db.flush()
        db.add(ClassSession(class_id=90, teaching_week=1, topic="Giữ lịch sử",
                            starts_at=NOW-timedelta(days=3), ends_at=NOW-timedelta(days=2)))
    body = dict(previous_topic="Cũ A", topic="Đạo hàm", expected_week=1)
    path = f"/teacher/sessions/{sid}/topic"
    assert client.put(path, json=body, headers=auth(2)).status_code == 403
    assert client.put(path, json=body, headers=auth(99)).status_code == 204  # Trợ giảng phụ trách lớp được sửa.
    assert client.put(f"/teacher/sessions/{other}/topic", json=dict(body, previous_topic="Cũ B", topic="Ghi đè")).status_code == 409
    third = create("12C", 12, "afternoon")
    with factory() as db:
        assert dict(db.execute(select(ClassSession.class_id, ClassSession.topic)
            .where(ClassSession.teaching_week == 1)).all()) == {
                first: "Đạo hàm", second: "Đạo hàm", third: "Đạo hàm", 90: "Giữ lịch sử"}

@pytest.mark.parametrize("weekly", [False, True])
def test_insert_keeps_grade_content_and_rejects_stale_editor(api, weekly):
    client, factory = api
    cid = client.post(URL, json=SETUP).json()["id"]
    with factory.begin() as db:
        rows = db.scalars(select(ClassSession).order_by(ClassSession.starts_at)).all()
        rows[1].topic, rows[2].topic = "Đạo hàm", "Tích phân"
        old = rows[1].id
        db.add(Class(id=80, grade=12, name="12B", starts_at=NOW))
        db.flush()
        for n, title in [(2, "Tên cũ"), (3, "Tích phân"), (5, "Ôn tập")]:
            start = datetime(2027, 1, n+11, 11)
            db.add(ClassSession(class_id=80, teaching_week=n, topic=title,
                                starts_at=start, ends_at=start+timedelta(hours=1)))
    if weekly:
        path = f"{URL}/{cid}/weekly"
        change = dict(mode="append", revision=client.get(path).json()["revision"],
                      first="2027-01-06", last="2027-01-06", slots=[dict(weekday=3, shift="afternoon")])
        assert client.post(path+"/preview", json=change).json()["added"] == 1
        with factory() as db:
            assert db.scalar(select(ClassSession.topic).where(ClassSession.class_id == 80,
                             ClassSession.teaching_week == 2)) == "Tên cũ"
        assert client.put(path, json=change).status_code == 200
    else:
        assert client.post(f"{URL}/{cid}/sessions/insert", json=dict(day="2027-01-06",
            shift="afternoon", expected_week=2, shifts_later=True, request_id=str(uuid4()))).status_code == 200
    with factory() as db:
        assert db.get(ClassSession, old).teaching_week == 3
        assert db.get(ClassSession, old).topic == "Tích phân"
        assert db.scalars(select(ClassSession.topic).where(ClassSession.teaching_week == 2)).all() == ["Đạo hàm"] * 2
        assert db.scalars(select(ClassSession.topic).where(ClassSession.teaching_week == 5)).all() == ["Ôn tập"] * 2
    assert client.put(f"/teacher/sessions/{old}/topic", json=dict(previous_topic="Tích phân",
                      topic="Sai tuần", expected_week=2)).status_code == 409


def test_close_mixed_outcomes_and_retry_preserve_history(api, monkeypatch):
    from app.models.notification import Notification
    from app.models.score_form import ScoreForm, ScoreItem, ScoreMark
    from app.models.tuition import TuitionCharge, TuitionReceipt
    from app.modules.students.teacher.enrollment.repository import EnrollmentRepository

    client, factory = api
    source, target = two_classes(client)
    now = datetime(2027, 1, 6, 12)
    monkeypatch.setattr(clock, "center_local_now", lambda: now)
    with factory.begin() as db:
        old = db.scalar(select(ClassSession).where(ClassSession.class_id == source, ClassSession.ends_at < now))
        sid = old.id
        old.attendance_closed_at = now
        db.add(ClassEnrollment(student_id=2, class_id=source, starts_at=NOW))
        for uid in (3, 4):
            add_student(db, uid, source)
        db.add(SessionAttendance(session_id=sid, student_id=2))
        db.add(ScoreForm(session_id=sid, teacher_id=1, closed_at=now))
        db.add(TuitionCharge(id=1, teacher_id=1, student_id=2, period=NOW.date(), amount=200000))
        db.flush()
        db.add(ScoreItem(id=1, session_id=sid, title="Quiz"))
        db.add(TuitionReceipt(id="r", charge_id=1, received_on=now.date(), amount=150000, method="cash"))
        db.flush()
        db.add(ScoreMark(item_id=1, student_id=2, score=9))
    url = f"{URL}/{source}/end"
    preview = client.get(url + "-preview").json()
    payload = dict(reason="finished", revision=preview["revision"], decisions=[
        dict(id=2, outcome="transfer", target=target), dict(id=3, outcome="finished"), dict(id=4, outcome="unplaced")])
    assert client.get(url + "-preview", headers=auth(2)).status_code == 403
    assert client.put(url, json=payload, headers=auth(2)).status_code == 403
    assert client.get(url + "-preview", headers=auth(99)).json() == preview  # Trợ giảng phụ trách lớp.
    result = client.put(url, json=payload)
    assert result.status_code == 200, result.text
    assert result.json()["cancelled_sessions"] == preview["upcoming"]
    assert client.put(url, json=payload).json()["released_students"] == 0
    assert client.put(url, json=dict(payload, reason="merge")).status_code == 409
    with factory() as db:
        assert EnrollmentRepository(db).finished_ids(now) == {3}
        assert db.get(Class, source).end_reason == "finished"
        entry = db.scalars(select(ClassEnrollment).where(ClassEnrollment.ends_at.is_(None))).one()
        assert (entry.student_id, entry.class_id, entry.starts_at) == (2, target, now)
        assert entry.completed_through_teaching_week == 1
        assert db.get(ClassSession, entry.entry_session_id).teaching_week > 1
        assert db.get(SessionAttendance, (sid, 2))
        assert db.get(ScoreMark, (1, 2)).score == 9
        assert db.get(TuitionCharge, 1).amount == 200000
        assert db.get(TuitionReceipt, "r").amount == 150000
        assert sorted(db.scalars(select(Notification.user_id).where(
            Notification.event_key.startswith(f"class-ended:{source}:")))) == [2, 3, 4]


@pytest.mark.parametrize("case", ["full", "reserved", "roster", "changed", "same", "grade", "expired", "duplicate", "missing"])
def test_close_rejects_invalid_plan_atomically(api, case):
    client, factory = api
    source, target = two_classes(client)
    with factory.begin() as db:
        db.get(Class, target).starts_at = NOW
        add_student(db, 3, source)
        add_student(db, 4, source)
        if case == "full":
            db.get(Class, target).default_capacity = 1
        if case == "reserved":
            db.get(Class, target).default_capacity = 2
            db.add(ClassEnrollment(student_id=2, class_id=target, starts_at=NOW + timedelta(days=2)))
    url = f"{URL}/{source}/end"
    preview = client.get(url + "-preview").json()
    decisions = [dict(id=i, outcome="transfer", target=target) for i in (3, 4)]
    with factory.begin() as db:
        if case == "roster":
            add_student(db, 5, source)
        elif case == "changed":
            db.get(Class, target).default_capacity = 30
        elif case == "same":
            decisions[1]["target"] = source
        elif case == "grade":
            db.get(Class, target).grade = 11
        elif case == "expired":
            db.get(Class, target).ends_at = NOW
        elif case == "duplicate":
            decisions[1]["id"] = 3
        elif case == "missing":
            decisions.pop()
    result = client.put(url, json=dict(reason="merge", revision=preview["revision"], decisions=decisions))
    assert result.status_code == 409, result.text
    with factory() as db:
        assert db.get(Class, source).ends_at > NOW
        assert all(e.class_id == source and e.ends_at is None for e in db.scalars(
            select(ClassEnrollment).where(ClassEnrollment.student_id.in_([3, 4]))))
        assert all(s.status == "scheduled" for s in db.scalars(select(ClassSession)))


def test_finish_grade_ten_and_reenroll(api):
    from app.modules.students.teacher.enrollment.repository import EnrollmentRepository

    client, factory = api
    source, target = two_classes(client)
    with factory.begin() as db:
        db.get(Student, 2).grade = 10
        for cid in (source, target):
            db.get(Class, cid).grade = 10
            db.get(Class, cid).starts_at = NOW
        db.add(ClassEnrollment(student_id=2, class_id=source, starts_at=NOW))
    url = f"{URL}/{source}/end"
    revision = client.get(url + "-preview").json()["revision"]
    result = client.put(url, json=dict(reason="finished", revision=revision, decisions=[dict(id=2, outcome="finished")]))
    assert result.status_code == 200, result.text
    assert client.get("/teacher/archive").json()[0]["students"][0]["id"] == 2
    with factory.begin() as db:
        assert EnrollmentRepository(db).finished_ids(NOW) == {2}
        db.add(ClassEnrollment(student_id=2, class_id=target, starts_at=NOW))
        db.flush()
        assert not EnrollmentRepository(db).finished_ids(NOW)


def test_close_rolls_back_all_moves_if_notifications_fail(api, monkeypatch):
    from app.modules.notifications.repository import NotificationRepository

    client, factory = api
    source, target = two_classes(client)
    with factory.begin() as db:
        db.get(Class, target).starts_at = NOW
        for uid in (3, 4):
            add_student(db, uid, source)
    url = f"{URL}/{source}/end"
    plan = client.get(url + "-preview").json()
    payload = dict(reason="merge", revision=plan["revision"],
                   decisions=[dict(id=i, outcome="transfer", target=target) for i in (3, 4)])

    def fail(*args):
        raise RuntimeError("notification failure")

    with monkeypatch.context() as patch:
        patch.setattr(NotificationRepository, "student_messages", fail)
        assert client.put(url, json=payload).status_code == 500
    assert client.get(url + "-preview").json() == plan
    with factory() as db:
        assert db.get(Class, source).end_reason is None
        assert all(e.class_id == source and e.exit_kind is None and e.ends_at is None
                   for e in db.scalars(select(ClassEnrollment)))
    assert client.put(url, json=payload).status_code == 200


def test_dashboard_counts_only_classes_still_running(api):
    client, factory = api
    ids = [client.post(URL, json=dict(SETUP, title=f"[TEST] {name}", weekly_slots=[dict(weekday=1, shift=shift)])).json()["id"]
           for name, shift in (("12A", "morning"), ("12B", "afternoon"), ("12C", "evening"))]
    with factory.begin() as db:  # NOW là thứ 6, 01/01/2027; tuần bắt đầu thứ 2, 28/12/2026.
        db.get(Class, ids[0]).ends_at = datetime(2026, 12, 20, 23, 59, 59)  # Kết thúc từ tuần trước.
        db.get(Class, ids[1]).ends_at = datetime(2026, 12, 30, 23, 59, 59)  # Kết thúc trong tuần này.
    rows = {row["class_id"]: row["active"] for row in client.get(f"{URL}/attendance/weekly-totals").json()}
    assert rows == {ids[1]: False, ids[2]: True}


def test_assistant_tasks_only_cover_own_classes(api):
    client, factory = api
    with factory.begin() as db:
        db.add(User(id=98, full_name="[TEST]", role=UserRole.TEACHING_ASSISTANT, phone_number="98",
                    hashed_password="unused", must_change_password=False))
    client.post(URL, json=SETUP)  # Khối 12, trợ giảng 99.
    client.post(URL, json=dict(SETUP, title="[TEST] Toán 11A", grade=11, assistant_id=98,
                               weekly_slots=[dict(weekday=2, shift="morning")], first_date="2027-01-05"))

    def grades(uid):
        response = client.get("/teacher/dashboard/tasks", headers=auth(uid))
        assert response.status_code == 200
        return {task["grade"] for task in response.json()["materials"]}

    assert grades(1) == {11, 12}
    assert grades(99) == {12} and grades(98) == {11}


def test_weekly_resend_returns_first_result(api):
    client, _ = api
    cid = client.post(URL, json=SETUP).json()["id"]
    path = f"{URL}/{cid}/weekly"
    change = dict(mode="append", revision=client.get(path).json()["revision"], first="2027-01-06",
                  last="2027-01-14", slots=[dict(weekday=3, shift="afternoon")], request_id=str(uuid4()))
    first = client.put(path, json=change)
    assert first.status_code == 200 and first.json()["added"] == 2
    again = client.put(path, json=change)  # Mất phản hồi, cô bấm Lưu lần nữa.
    assert again.status_code == 200 and again.json() == first.json()
    assert len(client.get(f"{URL}/{cid}/attendance/sessions").json()["sessions"]) == 6
    stale = client.put(path, json=dict(change, request_id=str(uuid4())))  # Nội dung khác mã: vẫn báo lịch đã đổi.
    assert stale.status_code == 409
    assert client.put(path, json={k: v for k, v in change.items() if k != "request_id"}).status_code == 409


def test_class_title_drops_hidden_characters(api):
    client, factory = api
    hidden = client.post(URL, json=dict(SETUP, title="Toa\u0301n\u200b 12\u202eA1\ufeff"))  # Dấu tách rời, zero-width, đổi chiều, BOM.
    assert hidden.status_code == 201
    with factory() as db:
        assert db.get(Class, hidden.json()["id"]).name == "Toán 12A1"
    twin = client.post(URL, json=dict(SETUP, title="Toán 12A1", weekly_slots=[dict(weekday=1, shift="afternoon")]))
    assert twin.status_code == 409  # Nhìn giống nhau là trùng tên trong khối.
    blank = client.post(URL, json=dict(SETUP, title="\u200b\u200b", weekly_slots=[dict(weekday=1, shift="evening")]))
    assert blank.status_code == 422


def test_assistant_manages_only_own_class(api):
    client, factory = api
    with factory.begin() as db:
        db.add(User(id=98, full_name="[TEST]", role=UserRole.TEACHING_ASSISTANT, phone_number="98",
                    hashed_password="unused", must_change_password=False))
    own = client.post(URL, json=SETUP).json()["id"]
    other = client.post(URL, json=dict(SETUP, title="[TEST] Toán 11A", grade=11, assistant_id=98,
                                       weekly_slots=[dict(weekday=2, shift="morning")], first_date="2027-01-05")).json()["id"]
    assert client.post(URL, headers=auth(99), json=dict(SETUP, title="[TEST] Mới")).status_code == 403

    def edit(**change):
        return dict(title="[TEST] Toán 12A1", capacity=30, previous_title="[TEST] Toán 12A",
                    previous_capacity=32, **change)

    assert client.put(f"{URL}/{own}", headers=auth(99), json=edit(assistant_id=98, previous_assistant_id=99)).status_code == 403
    assert client.put(f"{URL}/{own}", headers=auth(99), json=edit()).status_code == 204
    with factory.begin() as db:
        assert (db.get(Class, own).name, db.get(Class, own).assistant_id) == ("[TEST] Toán 12A1", 99)
    more = dict(first_date="2027-01-18", weekly_slots=[dict(weekday=1, shift="afternoon")], request_id=str(uuid4()))
    for path in (f"{URL}/{other}", f"{URL}/{other}/weekly", f"{URL}/{other}/end-preview"):
        assert client.get(path, headers=auth(99)).status_code in (404, 405)
    assert client.put(f"{URL}/{other}", headers=auth(99), json=edit()).status_code == 404
    assert client.post(f"{URL}/{other}/sessions", headers=auth(99), json=more).status_code == 404
    assert client.put(f"{URL}/{other}/end", headers=auth(99)).status_code == 404
    slot = dict(day="2027-01-06", shift="afternoon")
    assert other not in [o["id"] for o in client.get(URL + "/slot/options", headers=auth(99), params=slot).json()]
    result = client.post(f"{URL}/{own}/sessions", headers=auth(99), json=more)
    assert result.status_code == 200, result.text


def test_restore_mistakenly_ended_class(api, monkeypatch):
    # Lát 4.3: mở lại lớp kết thúc nhầm, đưa học sinh về và xếp lại buổi chưa học.
    client, factory = api
    ending, other = two_classes(client)
    mine = session_ids(client, ending)
    with factory.begin() as db:
        db.add(Student(user_id=3, grade=12))
        db.add(User(id=3, full_name="[TEST] Em B", role=UserRole.STUDENT, phone_number="3",
                    hashed_password="unused", must_change_password=False))
        db.add(ClassEnrollment(student_id=2, class_id=ending, starts_at=NOW - timedelta(days=1)))
        db.add(ClassEnrollment(student_id=3, class_id=ending, starts_at=NOW - timedelta(days=1)))
    end = datetime(2027, 1, 4, 12)
    monkeypatch.setattr(clock, "center_local_now", lambda: end)
    url = f"{URL}/{ending}"
    payload = dict(reason="merge", revision=client.get(url + "/end-preview").json()["revision"],
                   decisions=[dict(id=2, outcome="unplaced"), dict(id=3, outcome="transfer", target=other)])
    assert client.put(url + "/end", json=payload).json()["cancelled_sessions"] == 3
    assert client.post(url + "/restore", headers=auth(2)).status_code == 403
    assert client.post(f"{URL}/{other}/restore").json()["restored_sessions"] == 0  # Lớp chưa kết thúc.
    later = datetime(2027, 1, 7, 12)  # Buổi 07/01 tối vẫn còn; buổi 11/01, 14/01 cũng còn.
    monkeypatch.setattr(clock, "center_local_now", lambda: later)
    result = client.post(url + "/restore")
    assert result.status_code == 200, result.text
    assert result.json() == {"restored_sessions": 3, "skipped_sessions": 0, "returned_students": 2}
    assert client.post(url + "/restore").json()["returned_students"] == 0  # Gửi lại: đã mở.
    with factory() as db:
        group = db.get(Class, ending)
        # Ngày kết thúc dự kiến (14/01) được trả lại.
        assert (group.ends_at, group.end_reason, group.end_snapshot) == (datetime(2027, 1, 14, 23, 59, 59), None, None)
        assert {db.get(ClassSession, sid).status for sid in mine} == {"scheduled"}
        open_rows = db.scalars(select(ClassEnrollment).where(ClassEnrollment.ends_at.is_(None))).all()
        assert sorted((r.student_id, r.class_id) for r in open_rows) == [(2, ending), (3, ending)]
    assert {r["id"]: r["status"] for r in client.get(URL).json()}[ending] != "ended"


def test_restore_blocked_when_student_moved_on(api, monkeypatch):
    client, factory = api
    ending, other = two_classes(client)
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=ending, starts_at=NOW - timedelta(days=1)))
    end = datetime(2027, 1, 4, 12)
    monkeypatch.setattr(clock, "center_local_now", lambda: end)
    url = f"{URL}/{ending}"
    payload = dict(reason="merge", revision=client.get(url + "/end-preview").json()["revision"],
                   decisions=[dict(id=2, outcome="transfer", target=other)])
    assert client.put(url + "/end", json=payload).status_code == 200
    with factory.begin() as db:
        sid = db.scalar(select(ClassSession.id).where(ClassSession.class_id == other).order_by(ClassSession.starts_at))
        db.add(SessionAttendance(session_id=sid, student_id=2))  # Em đã học buổi đầu ở lớp mới.
    blocked = client.post(url + "/restore")
    assert blocked.status_code == 409 and "[TEST]" in blocked.json()["detail"]
    with factory() as db:
        assert db.get(Class, ending).end_snapshot is not None
    # Lớp kết thúc trước khi có bản ghi khôi phục thì báo tạo lớp mới.
    with factory.begin() as db:
        db.get(Class, ending).end_snapshot = None
    assert "tạo lớp mới" in client.post(url + "/restore").json()["detail"]


def test_restore_blocked_when_student_account_locked(api, monkeypatch):
    # Em bị khóa hoặc đã được admin chuyển thành trợ giảng thì không mở lại chỗ học cho tài khoản đó.
    client, factory = api
    ending, _ = two_classes(client)
    with factory.begin() as db:
        db.add(ClassEnrollment(student_id=2, class_id=ending, starts_at=NOW - timedelta(days=1)))
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 4, 12))
    url = f"{URL}/{ending}"
    payload = dict(reason="merge", revision=client.get(url + "/end-preview").json()["revision"],
                   decisions=[dict(id=2, outcome="unplaced")])
    assert client.put(url + "/end", json=payload).status_code == 200
    with factory.begin() as db:
        db.get(User, 2).is_active = False
    blocked = client.post(url + "/restore")
    assert blocked.status_code == 409 and "bị khóa tài khoản" in blocked.json()["detail"]
    with factory() as db:
        assert db.get(Class, ending).end_snapshot is not None


def test_correct_class_grade_only_before_students_join(api):
    # Lát 4.2: tạo nhầm khối thì đổi được khi lớp chưa có học sinh; tên bài lấy theo khối mới.
    client, factory = api
    eleven = client.post(URL, json=dict(SETUP, title="[TEST] Toán 11A", grade=11, first_date="2027-01-05",
                                        weekly_slots=[dict(weekday=2, shift="morning")])).json()["id"]
    with factory.begin() as db:
        for row in db.scalars(select(ClassSession).where(ClassSession.class_id == eleven)):
            row.topic = f"Khối 11 tuần {row.teaching_week}"
    cid = client.post(URL, json=SETUP).json()["id"]
    body = dict(title="[TEST] Toán 12A", capacity=32, previous_title="[TEST] Toán 12A", previous_capacity=32,
                grade=11, previous_grade=12)
    assert client.put(f"{URL}/{cid}", json={**body, "previous_grade": 11}).status_code == 409  # Tab cũ.
    assert client.put(f"{URL}/{cid}", json={**body, "title": "[TEST] Toán 11A"}).status_code == 409  # Trùng tên khối 11.
    assert client.put(f"{URL}/{cid}", json=body).status_code == 204
    assert client.put(f"{URL}/{cid}", json=body).status_code == 204  # Gửi lại.
    with factory() as db:
        assert db.get(Class, cid).grade == 11
        topics = [r.topic for r in db.scalars(select(ClassSession).where(ClassSession.class_id == cid)
                                              .order_by(ClassSession.teaching_week))]
        assert topics[:2] == ["Khối 11 tuần 1", "Khối 11 tuần 2"]
    with factory.begin() as db:
        db.add(Student(user_id=3, grade=11))
        db.add(User(id=3, full_name="[TEST] Em", role=UserRole.STUDENT, phone_number="3",
                    hashed_password="unused", must_change_password=False))
        db.add(ClassEnrollment(student_id=3, class_id=cid, starts_at=NOW))
    back = dict(body, grade=12, previous_grade=11)
    blocked = client.put(f"{URL}/{cid}", json=back)
    assert blocked.status_code == 409 and "tạo lớp mới" in blocked.json()["detail"]
    with factory() as db:
        assert db.get(Class, cid).grade == 11
