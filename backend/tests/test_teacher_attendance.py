import json
import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from threading import Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from app.core import clock
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import engine as mysql_engine, get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance, SessionsTransfer
from app.models.student import Student
from app.models.user import User
from app.modules.classes.attendance.repository import TeacherAttendanceRepository
from app.modules.classes.attendance import router as attendance_router
from app.modules.schedule.student.repository import ScheduleRepository


START = datetime(2026, 12, 8, 7, 30)
NOW = START + timedelta(minutes=15)


def auth(user_id):
    return {"Authorization": f"Bearer {create_access_token({'id': user_id}, timedelta(minutes=5))}"}


def attendance(session):
    return f"/teacher/sessions/{session}/attendance"


@pytest.fixture
def attendance_world(request, monkeypatch, sqlite_engine):
    engine = mysql_engine if getattr(request, "param", None) == "mysql" else sqlite_engine
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW)
    factory = sessionmaker(bind=engine)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: factory)

    with factory.begin() as db:
        unique = uuid4().hex
        people = [User(full_name="[TEST] trùng tên", phone_number=unique + str(i), hashed_password="unused",
                       role=UserRole.TEACHER if i == 0 else UserRole.STUDENT, must_change_password=False) for i in range(6)]
        classes = [Class(name=f"[TEST] attendance {unique} {i}", grade=12, starts_at=START - timedelta(days=7))
                   for i in range(2)]
        db.add_all([*people, *classes])
        db.flush()
        teacher, moved, pending, regular, late, historical = [person.id for person in people]
        user_ids = [person.id for person in people]
        class_ids = [classroom.id for classroom in classes]
        db.add_all(Student(user_id=person, grade=12) for person in user_ids[1:])
        lessons = [ClassSession(class_id=class_id, topic="[TEST] attendance", teaching_week=1, starts_at=start,
                                ends_at=start + timedelta(hours=2), status=status)
                   for class_id, start, status in (
                       (class_ids[0], START, "scheduled"), (class_ids[1], START + timedelta(minutes=10), "scheduled"),
                       (class_ids[1], START + timedelta(days=1), "scheduled"), (class_ids[1], START, "cancelled"),
                   )]
        db.add_all(lessons)
        db.flush()
        origin, target, future, cancelled = [lesson.id for lesson in lessons]
        enrollments = [ClassEnrollment(student_id=person, class_id=class_ids[0],
                                       starts_at=START + (timedelta(hours=3) if person == late else -timedelta(days=3)))
                       for person in (moved, pending, regular, late)]
        db.add_all(enrollments)
        db.flush()
        regular_enrollment = enrollments[2].id
        db.add_all([
            SessionsTransfer(student_id=moved, original_session_id=origin, replacement_sessions_id=target),
            SessionsTransfer(student_id=pending, original_session_id=origin, replacement_sessions_id=target,
                             requires_confirmation=True),
            SessionAttendance(session_id=origin, student_id=historical),
        ])
    try:
        with TestClient(app) as client:
            yield client, factory, (teacher, moved, pending, regular, late, historical), (origin, target, future, cancelled), regular_enrollment
    finally:
        with factory.begin() as db:
            for model, key in ((SessionAbsence, SessionAbsence.student_id), (SessionAttendance, SessionAttendance.student_id),
                               (SessionsTransfer, SessionsTransfer.student_id),
                               (ClassEnrollment, ClassEnrollment.student_id), (Student, Student.user_id), (User, User.id)):
                db.execute(delete(model).where(key.in_(user_ids[1:] if model is not User else user_ids)))
            db.execute(delete(ClassSession).where(ClassSession.class_id.in_(class_ids)))
            db.execute(delete(Class).where(Class.id.in_(class_ids)))


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_class_attendance_schedule_picks_ongoing_then_latest_end(attendance_world, monkeypatch):
    client, factory, (teacher, student, *_), (origin, target, future, cancelled), _ = attendance_world
    teacher_headers = auth(teacher)
    with factory.begin() as db:
        class_id = db.get(ClassSession, target).class_id
        longer = ClassSession(
            class_id=class_id, topic="[TEST] earlier start, later end", starts_at=START - timedelta(minutes=30),
            ends_at=START + timedelta(hours=3), status="scheduled",
        )
        db.add(longer)
        db.flush()
        longer_id = longer.id

    classes_path = "/teacher/classes/attendance"
    path = f"/teacher/classes/{class_id}/attendance/sessions"
    assert client.get(classes_path).status_code == 401
    assert client.get(classes_path, headers=auth(student)).status_code == 403
    assert client.get(path, headers=auth(student)).status_code == 403
    classrooms = client.get(classes_path, headers=teacher_headers).json()
    assert class_id in {entry["id"] for entry in classrooms}
    assert client.get("/teacher/classes/2147483647/attendance/sessions", headers=teacher_headers).status_code == 404

    for moment, expected in (
        (START - timedelta(days=1), longer_id),
        (START + timedelta(minutes=10), target),
        (START + timedelta(hours=2, minutes=10), longer_id),
        (START + timedelta(hours=3), longer_id),
        (START + timedelta(days=1), future),
    ):
        monkeypatch.setattr(clock, "center_local_now", lambda: moment)
        response = client.get(path, headers=teacher_headers)
        assert response.status_code == 200
        schedule = response.json()
        assert schedule["default_session_id"] == expected
        ids = [item["id"] for item in schedule["sessions"]]
        assert ids == [longer_id, target, future]
        assert origin not in ids and cancelled not in ids
        assert all(item["starts_at"].endswith("+07:00") for item in schedule["sessions"])

    response = client.get(attendance(target), headers=teacher_headers)
    assert response.status_code == 200 and response.json()["session_id"] == target
    with factory.begin() as db:
        for lesson in db.scalars(select(ClassSession).where(ClassSession.class_id == class_id)):
            lesson.status = "cancelled"
    assert client.get(path, headers=teacher_headers).json() == {"default_session_id": None, "sessions": []}


def test_roster_shows_confirmed_transfer_on_both_sides_and_keeps_recorded_history(attendance_world):
    client, _, (teacher, moved, pending, regular, _, historical), (origin, target, _, _), _ = attendance_world
    source = client.get(attendance(origin), headers=auth(teacher)).json()
    destination = client.get(attendance(target), headers=auth(teacher)).json()
    assert source["can_mark"] and destination["can_mark"]
    assert {row["student_id"]: (row["assignment"], row["present"]) for row in source["students"]} == {
        moved: ("transferred_out", False), pending: ("assigned", False),
        regular: ("assigned", False), historical: ("assigned", True),
    }
    assert [(row["student_id"], row["assignment"]) for row in destination["students"]] == [(moved, "transferred_in")]


def test_teacher_attendance_stream_sends_current_roster_and_checks_role(attendance_world, monkeypatch):
    client, _, (teacher, student, *_), (origin, *_), _ = attendance_world
    monkeypatch.setattr(attendance_router, "stream_checks", 0)
    path = attendance(origin) + "/stream"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=auth(student)).status_code == 403
    headers = auth(teacher)
    response = client.get(path, headers=headers)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.headers["x-accel-buffering"] == "no"
    assert json.loads(response.text.removeprefix("data: ")) == client.get(attendance(origin), headers=headers).json()


def test_only_current_session_accepts_presence_and_retries_are_safe(attendance_world):
    client, factory, (teacher, moved, pending, _, _, _), (origin, target, future, cancelled), _ = attendance_world
    assert client.put(f"{attendance(origin)}/{moved}/present", headers=auth(teacher)).json()["detail"]["code"] == "ASSIGNMENT_CHANGED"
    assert client.put(f"{attendance(target)}/{pending}/present", headers=auth(teacher)).status_code == 409
    assert client.put(f"{attendance(future)}/{moved}/present", headers=auth(teacher)).json()["detail"]["code"] == "SESSION_NOT_STARTED"
    assert client.get(attendance(cancelled), headers=auth(teacher)).status_code == 404
    assert client.get(attendance(target), headers=auth(moved)).status_code == 403
    assert client.put(f"{attendance(target)}/{moved}/present", headers=auth(moved)).status_code == 403
    for _ in range(2):
        assert client.put(f"{attendance(target)}/{moved}/present", headers=auth(teacher)).status_code == 204
    assert client.get(attendance(target), headers=auth(teacher)).json()["students"][0]["present"]
    with factory() as db:
        assert db.scalars(select(SessionAttendance.session_id).where(SessionAttendance.student_id == moved)).all() == [target]


def test_teacher_can_unmark_transfer_and_only_assigned_students_become_absent(attendance_world, monkeypatch):
    client, factory, (teacher, moved, pending, regular, late, historical), (origin, target, _, _), _ = attendance_world
    headers = auth(teacher)
    source = attendance(origin)
    destination = attendance(target)
    assert client.put(f"{source}/{regular}/present", headers=headers).status_code == 204
    assert client.get(f"{source}/{regular}/transfer-options", headers=headers).status_code == 409
    for _ in range(2):
        assert client.delete(f"{source}/{regular}/present", headers=headers).status_code == 204
    assert next(row for row in client.get(source, headers=headers).json()["students"] if row["student_id"] == regular) == {
        "student_id": regular, "full_name": "[TEST] trùng tên", "assignment": "assigned", "present": False,
        "absent": False, "destination": None,
        "can_mark_after_close": False, "removal_id": None, "previous_session_label": None,
    }
    options = client.get(f"{source}/{regular}/transfer-options", headers=headers).json()
    option = next(item for item in options["options"] if item["session_id"] == target)
    transfer_body = {"original_session_id": options["original_session_id"], "target_session_id": target,
                     "expected_target_starts_at": option["starts_at"], "expected_target_ends_at": option["ends_at"]}
    assert client.put(f"{source}/{regular}/transfer", headers=headers, json=transfer_body).status_code == 204
    assert client.put(f"{destination}/{regular}/present", headers=headers).status_code == 204

    assert client.put(f"{source}/close", headers=headers).json()["detail"]["code"] == "SESSION_NOT_ENDED"
    assert not next(row for row in client.get(source, headers=headers).json()["students"] if row["student_id"] == pending)["absent"]
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2))
    source_result = client.get(source, headers=headers).json()
    assert source_result["closed_at"] and not client.get(destination, headers=headers).json()["closed_at"]
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2, minutes=10))
    target_result = client.get(destination, headers=headers).json()
    for path in (source, destination):
        assert client.put(f"{path}/close", headers=headers).status_code == 204
        assert client.put(f"{path}/close", headers=headers).status_code == 204
    assert source_result["closed_at"] and target_result["closed_at"]
    source_rows = {row["student_id"]: row for row in source_result["students"]}
    assert source_rows[regular]["assignment"] == "transferred_out" and source_rows[regular]["destination"]
    assert source_rows[moved]["assignment"] == "transferred_out"
    assert not source_rows[moved]["absent"] and not source_rows[regular]["absent"]
    assert source_rows[historical]["present"] and not source_rows[historical]["absent"]
    assert source_rows[pending]["absent"] and late not in source_rows
    assert {row["student_id"] for row in target_result["students"] if row["absent"]} == {moved}
    assert client.put(f"{source}/{pending}/transfer", headers=headers, json=transfer_body).status_code == 409
    with factory() as db:
        assert set(db.execute(select(SessionAbsence.session_id, SessionAbsence.student_id).where(
            SessionAbsence.session_id.in_([origin, target]),
        )).all()) == {(origin, pending), (target, moved)}


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_teacher_can_correct_each_closed_row_after_hours(attendance_world, monkeypatch):
    client, factory, (teacher, moved, pending, regular, late, historical), (origin, _, _, _), _ = attendance_world
    headers = auth(teacher)
    source = attendance(origin)
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2))
    initial = client.get(source, headers=headers).json()
    absent_path = f"{source}/{pending}/present"
    assert client.put(absent_path, headers=headers).status_code == 204
    historical_path = f"{source}/{historical}/present"
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.put(f"{source}/{moved}/present", headers=headers).status_code == 409
    assert client.put(f"{source}/{late}/present", headers=headers).status_code == 409
    assert client.delete(historical_path, headers=headers).status_code == 204
    for _ in range(2):
        assert client.delete(absent_path, headers=headers).status_code == 204
    result = client.get(source, headers=headers).json()
    rows = {row["student_id"]: row for row in result["students"]}
    assert result["closed_at"] == initial["closed_at"] and result["can_mark"]
    assert all(rows[key]["can_mark_after_close"] and not rows[key]["present"] and not rows[key]["absent"]
               for key in (pending, historical))
    assert rows[regular]["absent"]
    assert not rows[moved]["can_mark_after_close"] and late not in rows
    assert client.put(f"{source}/close", headers=headers).status_code == 204
    assert client.put(historical_path, headers=headers).status_code == 204
    with factory() as db:
        assert db.get(SessionAbsence, (origin, pending)).pending
        assert db.get(SessionAttendance, (origin, pending)) is None
        assert db.get(SessionAttendance, (origin, historical)) is not None
        assert db.get(SessionAbsence, (origin, historical)) is None
        assert not db.get(SessionAbsence, (origin, regular)).pending


def test_reconfirming_an_existing_change_preserves_ended_origin_absence(attendance_world, monkeypatch):
    client, factory, (teacher, _, pending, regular, _, _), (origin, target, _, _), enrollment = attendance_world
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2, seconds=1))
    target_fields = {"target_session_id": target, "expected_target_starts_at": (START + timedelta(minutes=10)).isoformat(),
                     "expected_target_ends_at": (START + timedelta(hours=2, minutes=10)).isoformat()}
    assert client.put(f"/schedule/temporary-transfers/{origin}", headers=auth(regular), json={
        **target_fields, "expected_enrollment_id": enrollment, "expected_current_session_id": origin,
    }).status_code == 409
    assert client.put(f"/schedule/temporary-transfers/{origin}/reconfirm", headers=auth(pending), json=target_fields).status_code == 204
    row = next(row for row in client.get(attendance(origin), headers=auth(teacher)).json()["students"]
               if row["student_id"] == pending)
    assert row["absent"] and row["assignment"] == "transferred_out"
    with factory() as db:
        assert db.get(SessionAbsence, (origin, pending)) is not None
    assert client.put(f"{attendance(origin)}/close", headers=auth(teacher)).status_code == 204


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_add_student_to_ended_attendance_then_tick_separately(attendance_world, monkeypatch):
    client, factory, (teacher, moved, _, regular, *_), (origin, target, _, _), _ = attendance_world
    headers = auth(teacher)
    source, destination = attendance(origin), attendance(target)
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.get(f"{destination}/addition-candidates", headers=auth(regular)).status_code == 403
    candidates = {row["student_id"]: row for row in client.get(f"{destination}/addition-candidates", headers=headers).json()}
    assert moved not in candidates and candidates[regular]["attended_sessions"] == []
    assert candidates[regular]["origins"][0]["original_session_id"] == origin
    request = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": []}
    path = f"{destination}/{regular}/addition"
    with ThreadPoolExecutor(max_workers=2) as pool:
        if factory.kw["bind"].dialect.name == "mysql":
            calls = [pool.submit(client.put, path, headers=headers, json=request) for _ in range(2)]
            assert [call.result().status_code for call in calls] == [204, 204]
        else:
            assert client.put(path, headers=headers, json=request).status_code == 204
            assert client.put(path, headers=headers, json=request).status_code == 204
    roster = client.get(destination, headers=headers).json()
    added = next(row for row in roster["students"] if row["student_id"] == regular)
    assert roster["closed_at"] and roster["can_add"] and roster["can_mark"]
    assert added["can_mark_after_close"] and not added["present"] and not added["absent"]
    assert client.put(f"/student/attendance/{target}/check-in", headers=auth(regular)).status_code == 409
    assert client.put(f"{destination}/{moved}/present", headers=headers).status_code == 204
    assert client.put(f"{destination}/{regular}/present", headers=headers).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (target, regular)) is not None
        assert db.get(SessionAbsence, (origin, regular)) is not None
    assert client.delete(f"{destination}/{regular}/present", headers=headers).status_code == 204
    added = next(row for row in client.get(destination, headers=headers).json()["students"] if row["student_id"] == regular)
    assert not added["present"] and not added["absent"]


def test_added_student_with_other_presence_requires_current_acknowledgment(attendance_world, monkeypatch):
    client, factory, (teacher, _, _, regular, late, *_), (origin, target, future, _), _ = attendance_world
    headers = auth(teacher)
    source, destination = attendance(origin), attendance(target)
    assert client.put(f"{source}/{regular}/present", headers=headers).status_code == 204
    response = client.get(f"{destination}/addition-candidates", headers=headers)
    options = {row["student_id"]: row for row in response.json()}
    assert [session["session_id"] for session in options[regular]["attended_sessions"]] == [origin]
    assert options[late]["origins"] == []
    assert client.get(f"{attendance(future)}/addition-candidates", headers=headers).status_code == 409
    request = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": [future]}
    path = f"{destination}/{regular}/addition"
    assert client.put(path, headers=headers, json=request).json()["detail"]["code"] == "ATTENDED_WEEK"
    request["acknowledged_session_ids"] = [origin]
    assert client.put(path, headers=headers, json=request).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (origin, regular)) is not None
        assert db.get(SessionAttendance, (target, regular)) is None
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.put(f"{destination}/{regular}/present", headers=headers).status_code == 204


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_undo_addition_restores_selected_original_and_previous_transfer(attendance_world, monkeypatch):
    client, factory, (teacher, _, _, regular, *_), (origin, target, future, _), _ = attendance_world
    headers = auth(teacher)
    source, destination = attendance(origin), attendance(target)
    with factory.begin() as db:
        old = db.get(ClassSession, origin)
        other = ClassSession(class_id=old.class_id, teaching_week=1, topic="[TEST] same week",
                             starts_at=START + timedelta(days=2), ends_at=START + timedelta(days=2, hours=2))
        db.add(other)
        db.flush()
        other_id = other.id
    choices = client.get(f"{source}/{regular}/transfer-options", headers=headers).json()["options"]
    option = next(candidate for candidate in choices if candidate["session_id"] == future)
    assert client.put(f"{source}/{regular}/transfer", headers=headers, json={
        "original_session_id": origin, "target_session_id": future, "expected_target_starts_at": option["starts_at"],
        "expected_target_ends_at": option["ends_at"],
    }).status_code == 204

    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    candidates = client.get(f"{destination}/addition-candidates", headers=headers).json()
    candidate = next(row for row in candidates if row["student_id"] == regular)
    assert {(row["original_session_id"], row["current_session_id"]) for row in candidate["origins"]} == {
        (origin, future), (other_id, other_id),
    }
    add_path = f"{destination}/{regular}/addition"
    data = {"original_session_id": origin, "expected_current_session_id": future, "acknowledged_session_ids": []}
    assert client.put(add_path, headers=headers, json={**data, "original_session_id": other_id}).status_code == 409
    assert client.put(add_path, headers=headers, json=data).status_code == 204
    row = next(row for row in client.get(destination, headers=headers).json()["students"] if row["student_id"] == regular)
    remove_path = f"{add_path}/{row['removal_id']}"
    assert client.put(f"{destination}/{regular}/present", headers=headers).status_code == 204
    assert client.delete(remove_path, headers=auth(regular)).status_code == 403
    assert client.delete(remove_path, headers=headers).status_code == 204
    assert client.delete(remove_path, headers=headers).status_code == 204
    with factory() as db:
        previous = db.get(SessionsTransfer, (regular, origin))
        assert previous.replacement_sessions_id == future and previous.attendance_addition is None
        assert db.get(SessionAttendance, (target, regular)) is None
        assert db.get(SessionAbsence, (target, regular)) is None
        assert db.get(SessionsTransfer, (regular, other_id)) is None
    assert client.put(add_path, headers=headers, json=data).status_code == 204
    assert client.delete(remove_path, headers=headers).status_code == 409


def test_student_check_in_uses_confirmed_session_and_half_open_hours(attendance_world, monkeypatch):
    client, factory, (teacher, moved, pending, _, late, _), (origin, target, _, _), _ = attendance_world
    current = "/student/attendance/current"
    target_check_in = f"/student/attendance/{target}/check-in"
    student = auth(moved)
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(minutes=9, seconds=59))
    upcoming = client.get(current, headers=student).json()["lesson"]
    assert (upcoming["id"], upcoming["state"]) == (target, "upcoming")
    assert client.put(target_check_in, headers=student).status_code == 409

    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(minutes=10))
    assert client.get(current, headers=student).json()["lesson"]["state"] == "open"
    assert client.get(current, headers=auth(pending)).json()["lesson"]["id"] == origin
    assert client.put(f"/student/attendance/{origin}/check-in", headers=student).status_code == 409
    assert client.put(target_check_in, headers=auth(late)).status_code == 409
    assert client.put(target_check_in, headers=auth(teacher)).status_code == 403
    for _ in range(2):
        assert client.put(target_check_in, headers=student).json()["lesson"]["state"] == "present"
    assert client.get(current, headers=student).json()["lesson"]["id"] == target
    with factory() as db:
        assert db.scalars(select(SessionAttendance.student_id).where(SessionAttendance.session_id == target)).all() == [moved]
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2, minutes=10))
    assert client.get(current, headers=student).json()["lesson"] is None
    replay = client.put(target_check_in, headers=student)
    assert replay.status_code == 200
    assert (replay.json()["lesson"]["id"], replay.json()["lesson"]["state"]) == (target, "present")
    assert client.put(target_check_in, headers=auth(pending)).status_code == 409
    with factory() as db:
        assert db.scalars(select(SessionAttendance.student_id).where(SessionAttendance.session_id == target)).all() == [moved]


def test_student_dashboard_reflects_teacher_mark_and_legacy_close(attendance_world):
    client, factory, (teacher, moved, pending, regular, _, _), (origin, target, _, _), _ = attendance_world
    current = "/student/attendance/current"
    assert client.put(f"{attendance(target)}/{moved}/present", headers=auth(teacher)).status_code == 204
    assert client.get(current, headers=auth(moved)).json()["lesson"]["state"] == "present"
    with factory.begin() as db:
        db.get(ClassSession, origin).attendance_closed_at = NOW
    for student_id in (regular, pending):
        assert client.get(current, headers=auth(student_id)).json()["lesson"]["state"] == "closed"
        assert client.put(f"/student/attendance/{origin}/check-in", headers=auth(student_id)).status_code == 409


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_teacher_and_student_can_mark_the_same_lesson_concurrently(attendance_world):
    client, factory, (teacher, moved, _, _, _, _), (_, target, _, _), _ = attendance_world
    with ThreadPoolExecutor(max_workers=2) as pool:
        staff = pool.submit(client.put, f"{attendance(target)}/{moved}/present", headers=auth(teacher))
        student = pool.submit(client.put, f"/student/attendance/{target}/check-in", headers=auth(moved))
        assert staff.result().status_code == 204
        assert student.result().json()["lesson"]["state"] == "present"
    with factory() as db:
        assert db.scalars(select(SessionAttendance.student_id).where(SessionAttendance.session_id == target)).all() == [moved]


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_ended_snapshot_and_staff_addition_preserve_origin_absence(attendance_world, monkeypatch):
    client, factory, (teacher, _, _, regular, _, _), (origin, target, _, _), _ = attendance_world
    headers = auth(teacher)
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2))
    target_fields = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": []}
    with ThreadPoolExecutor(max_workers=2) as pool:
        closing = pool.submit(client.put, f"{attendance(origin)}/close", headers=headers)
        transferring = pool.submit(client.put, f"{attendance(target)}/{regular}/addition", headers=headers, json=target_fields)
        closed, moved = closing.result(), transferring.result()
    assert closed.status_code == moved.status_code == 204, (closed.text, moved.text)
    with factory() as db:
        assert db.get(SessionAbsence, (origin, regular)) is not None
        assert db.get(SessionsTransfer, (regular, origin)).replacement_sessions_id == target


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
@pytest.mark.parametrize("first", ["mark", "transfer"])
def test_presence_and_temporary_transfer_cannot_both_succeed(attendance_world, monkeypatch, first):
    client, factory, (teacher, _, _, regular, _, _), (origin, target, _, _), enrollment = attendance_world
    first_has_lock = Event()
    second_reached_lock = Event()

    def order_lock(name, original):
        def lock(repository, student_id):
            if name == first:
                result = original(repository, student_id)
                first_has_lock.set()
                assert second_reached_lock.wait(timeout=5)
                return result
            assert first_has_lock.wait(timeout=5)
            second_reached_lock.set()
            return original(repository, student_id)
        return lock

    monkeypatch.setattr(TeacherAttendanceRepository, "lock_student", order_lock("mark", TeacherAttendanceRepository.lock_student))
    monkeypatch.setattr(ScheduleRepository, "lock_student_grade", order_lock("transfer", ScheduleRepository.lock_student_grade))

    def mark():
        return client.put(f"{attendance(origin)}/{regular}/present", headers=auth(teacher))

    def transfer():
        return client.put(f"/schedule/temporary-transfers/{origin}", headers=auth(regular), json={
            "expected_enrollment_id": enrollment, "expected_current_session_id": origin, "target_session_id": target,
            "expected_target_starts_at": (START + timedelta(minutes=10)).isoformat(),
            "expected_target_ends_at": (START + timedelta(hours=2, minutes=10)).isoformat(),
        })

    with ThreadPoolExecutor(max_workers=2) as pool:
        mark_request = pool.submit(mark)
        transfer_request = pool.submit(transfer)
        marked, moved = mark_request.result(), transfer_request.result()
    expected = (204, 409) if first == "mark" else (409, 200)
    assert (marked.status_code, moved.status_code) == expected, (marked.text, moved.text)
    with factory() as db:
        assert (db.get(SessionAttendance, (origin, regular)) is not None) == (marked.status_code == 204)
        assert (db.get(SessionsTransfer, (regular, origin)) is not None) == (moved.status_code == 200)
