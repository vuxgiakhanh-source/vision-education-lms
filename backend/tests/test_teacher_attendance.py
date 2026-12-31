import asyncio
import json
import os
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from threading import Barrier, Event
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, event, select
from sqlalchemy.orm import sessionmaker

from app.core import clock
from app.core.dependencies import LoginIdentity
from app.core.enums.user_role import UserRole
from app.core.realtime import notify_change, shared_tick
from app.core.security import create_access_token
from app.database.database import engine as mysql_engine
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionsTransfer,
)
from app.models.student import Student
from app.models.user import User
from app.modules.classes.teacher.attendance import router as attendance_router
from app.modules.classes.teacher.attendance.repository import (
    TeacherAttendanceRepository,
)
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.dashboard.student.attendance import router as student_attendance_router
from app.modules.dashboard.student.attendance.repository import (
    StudentAttendanceRepository,
)
from app.modules.finance.teacher.repository import TuitionRepository
from app.modules.schedule.student.repository import ScheduleRepository
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)

START = datetime(2026, 12, 8, 7, 30)
NOW = START + timedelta(minutes=15)


def auth(user_id):
    return {"Authorization": f"Bearer {create_access_token({'id': user_id}, timedelta(minutes=5))}"}


def test_sweep_publishes_committed_lesson_before_next_commit_fails(attendance_world, monkeypatch):
    from scripts import sweep_attempts

    _, factory, _, (first, second, *_), _ = attendance_world
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
    changes = []
    monkeypatch.setattr(sweep_attempts, "publish", changes.append)

    def fail_second(db):
        if any(isinstance(row, ClassSession) and row.id == second for row in db.dirty):
            assert changes == [("schedule", "reports")]
            raise RuntimeError("second lesson")

    event.listen(factory, "before_commit", fail_second)
    try:
        with pytest.raises(RuntimeError, match="second lesson"):
            sweep_attempts.finalize_attendance_once()
    finally:
        event.remove(factory, "before_commit", fail_second)
    assert changes == [("schedule", "reports")]
    with factory() as db:
        assert db.get(ClassSession, first).attendance_closed_at is not None
        assert db.get(ClassSession, second).attendance_closed_at is None
    assert sweep_attempts.finalize_attendance_once() == 1
    assert sweep_attempts.finalize_attendance_once() == 0
    assert changes == [("schedule", "reports")] * 2


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_add_student_rechecks_roster_after_mysql_deadlock(attendance_world, monkeypatch):
    client, factory, (teacher, _, _, regular, *_), (origin, target, *_), _ = attendance_world
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    path = f"{attendance(target)}/{regular}/addition"
    body = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": []}
    locked = Event()
    original = TeacherAttendanceRepository.lock_student
    attempts = []

    def observe_lock(repo, uid):
        result = original(repo, uid)
        attempts.append(uid)
        locked.set()
        return result

    monkeypatch.setattr(TeacherAttendanceRepository, "lock_student", observe_lock)
    with ThreadPoolExecutor(max_workers=1) as pool:
        with factory.begin() as other:
            # A competing writer already modified both lessons. InnoDB rolls back
            # the cheaper transaction holding only the student lock.
            for sid in (origin, target):
                other.get(ClassSession, sid, with_for_update=True).topic = "Đổi nội dung"
            other.flush()
            pending = pool.submit(client.put, path, headers=auth(teacher), json=body)
            assert locked.wait(5)
            other.get(Student, regular, with_for_update=True)
        assert pending.result(timeout=10).status_code == 204
    assert attempts == [regular, regular]
    with factory() as db:
        assert db.get(SessionsTransfer, (regular, origin)).replacement_sessions_id == target
        assert db.get(SessionAttendance, (target, regular)) is None


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
@pytest.mark.parametrize("code, expected_attempts", [(1213, 2), (1205, 1)])
def test_add_student_bounds_lock_retries_and_rolls_back(attendance_world, monkeypatch, code, expected_attempts):
    from sqlalchemy.exc import OperationalError

    client, factory, (teacher, _, _, regular, *_), (origin, target, *_), _ = attendance_world
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    attempts = []

    def fail_addition(db, *_):
        if any(isinstance(row, SessionsTransfer) for row in db.new):
            attempts.append(code)
            raise OperationalError("insert", {}, Exception(code, "simulated contention"))

    event.listen(factory, "before_flush", fail_addition)
    try:
        response = client.put(f"{attendance(target)}/{regular}/addition", headers=auth(teacher), json={
            "original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": [],
        })
    finally:
        event.remove(factory, "before_flush", fail_addition)
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "ATTENDANCE_BUSY"
    assert response.json()["detail"]["message"]
    assert attempts == [code] * expected_attempts
    with factory() as db:
        assert db.get(SessionsTransfer, (regular, origin)) is None
        for sid in (origin, target):
            assert db.get(ClassSession, sid).attendance_closed_at is None
            assert db.get(SessionAbsence, (sid, regular)) is None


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


def test_dashboard_tasks_group_weeks_and_count_partial_payments(attendance_world, monkeypatch):
    from app.models.material import GradeMaterial
    from app.models.tuition import AttendanceCharge, TuitionCharge, TuitionReceipt
    from tuition import billable_lesson

    client, factory, (teacher, moved, *_), (origin, target, future, cancelled), _ = attendance_world
    path = "/teacher/dashboard/tasks"
    assert client.get(path, headers=auth(moved)).status_code == 403

    def tasks():
        response = client.get(path, headers=auth(teacher))
        assert response.status_code == 200 and response.headers["cache-control"] == "no-store"
        return response.json()

    assert tasks() == {"attendance": [], "materials": [{"session_id": origin, "grade": 12, "week": 1, "date": "2026-12-08"}],
                       "period": "2026-11", "unpaid": 0}
    with factory.begin() as db:
        db.get(ClassSession, future).teaching_week = 2
        db.get(ClassSession, cancelled).teaching_week = 3
        db.add(GradeMaterial(grade=12, teaching_week=1, name="file", description="", is_reference=False,
                             kind="lesson", upload_id=str(uuid4()), created_by=teacher, created_at=NOW,
                             updated_at=NOW, size_bytes=10, storage_path="test"))
        billable_lesson(db, teacher, moved, "2026-11-01", 100)
        charge = TuitionCharge(teacher_id=teacher, student_id=moved, period=date(2026, 11, 1), amount=100)
        db.add(charge)
        db.flush()
        db.add(AttendanceCharge(charge_id=charge.id))
        db.add(TuitionReceipt(id="r1", charge_id=charge.id, amount=50, received_on=NOW.date(), method="cash"))
    assert tasks()["unpaid"] == 1
    assert [task["week"] for task in tasks()["materials"]] == [2]
    with factory.begin() as db:
        db.get(TuitionReceipt, "r1").amount = 100
    assert tasks()["unpaid"] == 0
    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2027, 1, 1))
    assert tasks() == {"attendance": [], "materials": [], "period": "2026-12", "unpaid": 0}


def test_roster_shows_confirmed_transfer_on_both_sides_and_keeps_recorded_history(attendance_world):
    client, _, (teacher, moved, pending, regular, _, historical), (origin, target, _, _), _ = attendance_world
    source = client.get(attendance(origin), headers=auth(teacher)).json()
    destination = client.get(attendance(target), headers=auth(teacher)).json()
    assert source["can_mark"] and destination["can_mark"]
    assert {row["student_id"]: (row["assignment"], row["present"]) for row in source["students"]} == {
        moved: ("transferred_out", False), pending: ("assigned", False),
        regular: ("assigned", False), historical: ("assigned", True),
    }
    assert next(row for row in source["students"] if row["student_id"] == moved)["destination_session_id"] == target
    assert [(row["student_id"], row["assignment"]) for row in destination["students"]] == [(moved, "transferred_in")]
    assert destination["students"][0]["destination_session_id"] is None


def test_teacher_can_edit_a_transfer_from_the_destination_shown_in_the_origin_roster(attendance_world):
    client, _, (teacher, moved, *_), (origin, target, future, _), _ = attendance_world
    headers = auth(teacher)

    def origin_row():
        return next(row for row in client.get(attendance(origin), headers=headers).json()["students"]
                    if row["student_id"] == moved)

    def request_for(current_id, selected_id):
        path = f"{attendance(current_id)}/{moved}"
        result = client.get(f"{path}/transfer-options", headers=headers).json()
        assert result["original_session_id"] == origin
        choice = next(option for option in result["options"] if option["session_id"] == selected_id)
        return f"{path}/transfer", {
            "original_session_id": origin, "target_session_id": selected_id,
            "expected_target_starts_at": choice["starts_at"], "expected_target_ends_at": choice["ends_at"],
        }

    path, request = request_for(origin_row()["destination_session_id"], future)
    assert client.put(path, headers=headers, json=request).status_code == 204
    assert origin_row()["destination_session_id"] == future
    assert client.put(path, headers=headers, json=request).status_code == 409
    path, request = request_for(origin_row()["destination_session_id"], origin)
    assert client.put(path, headers=headers, json=request).status_code == 204
    row = origin_row()
    assert row["assignment"] == "assigned" and row["destination_session_id"] is None


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_edit_from_one_of_multiple_origins_preserves_the_shared_destination(attendance_world):
    client, factory, (teacher, moved, *_), (origin, target, future, _), _ = attendance_world
    with factory.begin() as db:
        second = ClassSession(class_id=db.get(ClassSession, origin).class_id, teaching_week=1, topic="[TEST] second origin",
                              starts_at=START + timedelta(days=2), ends_at=START + timedelta(days=2, hours=2))
        db.add(second)
        db.flush()
        second_id = second.id
        db.add(SessionsTransfer(student_id=moved, original_session_id=second_id, replacement_sessions_id=target))
        db.add(SessionAttendance(student_id=moved, session_id=target))
    headers = auth(teacher)
    path = f"{attendance(target)}/{moved}"
    assert client.get(f"{path}/transfer-options", headers=headers).status_code == 409
    result = client.get(f"{path}/transfer-options", headers=headers,
                        params={"original_session_id": origin, "allow_ended_sessions": True, "allow_present_correction": True}).json()
    assert result["original_session_id"] == origin and not result["present_in_current_session"]
    option = next(row for row in result["options"] if row["session_id"] == future)
    request = {"original_session_id": origin, "target_session_id": future,
               "expected_target_starts_at": option["starts_at"], "expected_target_ends_at": option["ends_at"],
               "allow_ended_sessions": True}
    assert client.put(f"{path}/transfer", headers=headers, json=request).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (target, moved)) is not None
        assert db.get(SessionsTransfer, (moved, origin)).replacement_sessions_id == future
        assert db.get(SessionsTransfer, (moved, second_id)).replacement_sessions_id == target


@pytest.mark.parametrize("before,label", [("present", "Có mặt"), ("absent", "Vắng")])
def test_closed_attendance_reset_logged_once(attendance_world, monkeypatch, before, label):
    from app.models.admin import AuditEntry

    client, factory, (teacher, _, _, student, *_), (origin, *_), _ = attendance_world
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    url = attendance(origin)
    assert client.put(url + "/close", headers=auth(teacher)).status_code == 204
    for value in (before, "pending", "pending"):
        assert client.put(f"{url}/{student}/status", headers=auth(teacher), json={"status": value}).status_code == 204
    with factory() as db:
        assert db.get(SessionAbsence, (origin, student)).pending
        log = db.query(AuditEntry).filter_by(action="Đặt lại Chưa điểm danh sau chốt").one()
        assert log.actor == teacher and log.target == f"Buổi #{origin} · HS{student}"
        assert log.changes["Điểm danh"] == [label, "Chưa điểm danh"]


def test_background_finalization_persists_only_unmarked_absences_and_counts(attendance_world, monkeypatch):
    client, factory, (teacher, moved, pending, regular, late, historical), (origin, target, *_), _ = attendance_world
    headers = auth(teacher)
    student_headers = auth(regular)
    totals = "/student/attendance/totals"
    weekly_totals = "/teacher/classes/attendance/weekly-totals"

    assert client.put(f"{attendance(origin)}/{regular}/status", headers=headers, json={"status": "pending"}).status_code == 204
    assert client.get("/student/attendance/current", headers=student_headers).json()["lesson"]["state"] == "open"
    assert client.get(totals, headers=student_headers).json() == {"present": 0, "absent": 0}

    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=2))
    roster = client.get(attendance(origin), headers=headers).json()["students"]
    assert next(row for row in roster if row["student_id"] == regular)["absent"]
    assert client.put(f"/student/attendance/{origin}/check-in", headers=student_headers).status_code == 409
    assert client.get(totals, headers=student_headers).json() == {"present": 0, "absent": 1}
    from app.modules.dashboard.student.attendance.router import _read_totals
    grouped = _read_totals(factory, {regular, moved, pending, historical})
    for uid, result in grouped.items():
        assert result.model_dump() == client.get(totals, headers=auth(uid)).json()
    assert sum(row["absent"] for row in client.get(weekly_totals, headers=headers).json()) == 2
    with factory() as db:
        assert db.get(SessionAbsence, (origin, regular)).pending is True

    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    from scripts import sweep_attempts

    changes = []
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: factory)
    monkeypatch.setattr(sweep_attempts, "publish", changes.append)
    assert sweep_attempts.finalize_attendance_once() == 2
    assert sweep_attempts.finalize_attendance_once() == 0
    assert changes == [("schedule", "reports")] * 2
    with factory() as db:
        assert db.get(SessionAbsence, (origin, pending)).pending is False
        assert db.get(SessionAbsence, (origin, regular)).pending is False
        assert db.get(SessionAbsence, (origin, moved)) is None
        assert db.get(SessionAbsence, (origin, late)) is None
    response = client.get(weekly_totals, headers=headers)
    assert response.headers["cache-control"] == "no-store"
    assert client.get(weekly_totals, headers=student_headers).status_code == 403
    weekly = response.json()
    assert {row["grade"] for row in weekly} == {12}
    assert sum(row["present"] for row in weekly) == 1 and sum(row["absent"] for row in weekly) == 3
    assert client.get(totals, headers=auth(historical)).json() == {"present": 1, "absent": 0}
    assert client.get(totals, headers=auth(pending)).json() == {"present": 0, "absent": 1}
    assert client.get(totals, headers=student_headers).json() == {"present": 0, "absent": 1}


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_makeup_counts_once_by_study_week_and_closes_when_no_session_remains(attendance_world, monkeypatch):
    client, factory, (teacher, _, missed, student, *_), (origin, target, future, _), _ = attendance_world
    with factory.begin() as db:
        db.get(ClassSession, future).teaching_week = 2
    deadline = START + timedelta(hours=2)
    target_deadline = deadline + timedelta(minutes=10)
    teacher_headers, student_headers = auth(teacher), auth(student)
    totals = "/student/attendance/totals"
    transfers = "/schedule/temporary-transfers"
    assert client.put(f"{attendance(origin)}/{missed}/status", headers=teacher_headers, json={"status": "absent"}).status_code == 204
    assert client.get(totals, headers=student_headers).json() == {"present": 0, "absent": 0}
    monkeypatch.setattr(clock, "center_local_now", lambda: deadline)
    assert client.get(totals, headers=student_headers).json() == {"present": 0, "absent": 1}
    weekly = client.get("/teacher/classes/attendance/weekly-totals", headers=teacher_headers).json()
    assert sum(row["absent"] for row in weekly) == 2
    with factory() as db:
        assert db.get(SessionAbsence, (origin, student)) is None
    with factory() as db:
        TeacherAttendanceService(TeacherAttendanceRepository(db), TemporaryTransferRepository(db)).finalize_due_attendance()

    def makeup_request(headers):
        options = client.get(f"{transfers}/options?makeup=true", headers=headers).json()
        source = options["source"]
        assert source["makeup"] and [row["session_id"] for row in options["options"]] == [target]
        return {
            "makeup": True, "expected_enrollment_id": source["enrollment_id"],
            "expected_current_session_id": source["current_session_id"], "target_session_id": target,
            "expected_target_starts_at": (START + timedelta(minutes=10)).isoformat(),
            "expected_target_ends_at": target_deadline.isoformat(),
        }

    stale_request = makeup_request(auth(missed))
    assert client.put(f"{transfers}/{origin}", headers=student_headers, json=makeup_request(student_headers)).status_code == 200
    assert client.put(f"/student/attendance/{target}/check-in", headers=student_headers).status_code == 200
    assert client.get(totals, headers=student_headers).json() == {"present": 1, "absent": 0}
    original = client.get(attendance(origin), headers=teacher_headers).json()["students"]
    assert next(row for row in original if row["student_id"] == student)["absent"]
    weekly = client.get("/teacher/classes/attendance/weekly-totals", headers=teacher_headers).json()
    assert sum(row["present"] for row in weekly) == 2
    assert sum(row["absent"] for row in weekly) == 1

    monkeypatch.setattr(clock, "center_local_now", lambda: target_deadline)
    assert client.put(f"{transfers}/{origin}", headers=auth(missed), json=stale_request).status_code == 409
    assert not client.get(f"{transfers}/options?makeup=true", headers=auth(missed)).json()["options"]
    assert client.get(totals, headers=auth(missed)).json() == {"present": 0, "absent": 1}


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_future_presence_and_corrected_presence_do_not_skip_week_when_changing_classes(attendance_world):
    client, factory, (teacher, _, _, regular, *_), (origin, target, future, _), _ = attendance_world
    with factory.begin() as db:
        origin_class = db.get(ClassSession, origin).class_id
        target_class = db.get(ClassSession, target).class_id
        future_lesson = db.get(ClassSession, future)
        future_lesson.class_id = origin_class
        future_lesson.teaching_week = 2
        # Data recorded before the attendance endpoint started rejecting future sessions.
        db.add(SessionAttendance(session_id=future, student_id=regular))
        next_target = ClassSession(class_id=target_class, teaching_week=2, topic="[TEST] next in target class",
                                   starts_at=START + timedelta(days=2), ends_at=START + timedelta(days=2, hours=2))
        db.add(next_target)
        db.flush()
        next_target_id = next_target.id
    student_headers, teacher_headers = auth(regular), auth(teacher)
    permanent = "/schedule/permanent-transfers"

    def options():
        data = client.get(permanent + "/options", headers=student_headers).json()
        return data, next(row["first_session"] for row in data["options"] if row["class_id"] == target_class)

    assert options()[1]["session_id"] == target
    old_status = f"{attendance(origin)}/{regular}/status"
    assert client.put(old_status, headers=teacher_headers, json={"status": "present"}).status_code == 204
    data, first = options()
    assert first["session_id"] == next_target_id
    confirmed = client.post(permanent, headers=student_headers, json={
        "target_class_id": target_class, "expected_current_enrollment_id": data["current_enrollment_id"], "expected_first_session": first,
    })
    assert confirmed.status_code == 200, confirmed.text
    assert client.put(old_status, headers=teacher_headers, json={"status": "pending"}).status_code == 204
    with factory() as db:
        enrollment = db.get(ClassEnrollment, confirmed.json()["enrollment_id"])
        assert enrollment.completed_through_teaching_week == 0
        assert enrollment.entry_session_id == target
    assert client.get("/student/attendance/current", headers=student_headers).json()["lesson"]["id"] == target


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_teacher_can_correct_presence_and_transfer_together(attendance_world):
    client, factory, (teacher, moved, *_), (origin, target, *_), _ = attendance_world
    headers = auth(teacher)
    current = f"{attendance(target)}/{moved}"
    assert client.put(f"{current}/present", headers=headers).status_code == 204
    assert client.get(f"{current}/transfer-options", headers=headers).status_code == 409
    result = client.get(f"{current}/transfer-options?allow_present_correction=true", headers=headers).json()
    assert result["present_in_current_session"] is True
    choice = next(option for option in result["options"] if option["session_id"] == origin)
    request = {"original_session_id": origin, "target_session_id": origin,
               "expected_target_starts_at": choice["starts_at"], "expected_target_ends_at": choice["ends_at"]}
    transfer = f"{current}/transfer"
    assert client.put(transfer, headers=headers, json=request).status_code == 409
    stale = {**request, "expected_target_ends_at": choice["starts_at"], "clear_current_presence": True}
    assert client.put(transfer, headers=headers, json=stale).status_code == 409
    with factory() as db:
        assert db.get(SessionAttendance, (target, moved)) is not None
        assert db.get(SessionsTransfer, (moved, origin)).replacement_sessions_id == target

    assert client.put(transfer, headers=headers, json={**request, "clear_current_presence": True}).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (target, moved)) is None
        assert db.get(SessionAttendance, (origin, moved)) is None
        assert db.get(SessionsTransfer, (moved, origin)).replacement_sessions_id is None
    assert client.put(f"/student/attendance/{target}/check-in", headers=auth(moved)).status_code == 409
    assert client.put(f"/student/attendance/{origin}/check-in", headers=auth(moved)).status_code == 200

    original = f"{attendance(origin)}/{moved}"
    assert client.put(f"{original}/present", headers=headers).status_code == 204
    assert client.get(f"{original}/transfer-options?allow_present_correction=true", headers=headers).status_code == 409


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


@pytest.mark.parametrize("field,value", [
    ("access_version", 1), ("is_active", False),
    ("must_change_password", True), ("role", UserRole.STUDENT),
])
def test_attendance_stream_stops_after_revocation(attendance_world, monkeypatch, field, value):
    _, factory, (teacher, _, _, regular, *_), (origin, *_), _ = attendance_world
    identity = LoginIdentity(teacher, 0, UserRole.TEACHER, False)
    monkeypatch.setattr(attendance_router, "stream_checks", 1)
    monkeypatch.setattr(attendance_router, "stream_check_interval", 0)

    async def exercise():
        response = await attendance_router.stream_attendance(identity, origin, factory)
        stream = response.body_iterator
        assert (await anext(stream)).startswith("data: ")
        with factory.begin() as db:
            setattr(db.get(User, teacher), field, value)
            db.add(SessionAttendance(session_id=origin, student_id=regular))
        assert await anext(stream, None) is None

    asyncio.run(exercise())


def test_attendance_notification_only_wakes_matching_session_once():
    async def exercise():
        calls = []
        topic = ("attendance", 42)
        tabs = [asyncio.create_task(shared_tick("teacher", lambda: calls.append(1), 10, topic=topic))
                for _ in range(3)]
        await asyncio.sleep(0)
        notify_change(("attendance", 43))
        await asyncio.sleep(0.12)
        assert not calls
        for _ in range(10):
            notify_change(topic)
        await asyncio.wait_for(asyncio.gather(*tabs), 2)
        assert calls == [1]

    asyncio.run(exercise())


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_batch_check_in_filters_students_individually(attendance_world):
    _, factory, (_, moved, pending, regular, late, historical), (origin, target, *_), enrollment = attendance_world
    ids = [moved, pending, regular, late, historical, pending]
    with factory.begin() as db:
        db.get(ClassEnrollment, enrollment).completed_through_teaching_week = 0
    with factory() as db:
        service = student_attendance_router.get_student_attendance_service(db)
        assert list(service.check_in_batch(ids, origin)) == [pending]
        assert service.check_in_batch(ids, origin) == {}
        assert list(service.check_in_batch(ids, target)) == [moved]
        assert service.check_in(regular, origin).lesson.state == "present"
    with factory() as db:
        assert set(db.scalars(select(SessionAttendance.student_id).where(
            SessionAttendance.session_id == origin))) == {historical, regular, pending}


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_moved_lesson_stays_assigned_after_attending_the_next_one(attendance_world, monkeypatch):
    client, factory, (teacher, moved, *_), (origin, target, *_), _ = attendance_world
    with factory.begin() as db:
        # Vào lớp bằng xếp lớp, chuyển bài 1 sang ca muộn hơn rồi học bài 2 ở lớp mình trước.
        enrollment = db.scalar(select(ClassEnrollment).where(ClassEnrollment.student_id == moved))
        enrollment.completed_through_teaching_week = 0
        following = ClassSession(class_id=enrollment.class_id, topic="[TEST] bài 2", teaching_week=2,
                                 starts_at=START + timedelta(days=1), ends_at=START + timedelta(days=1, hours=2), status="scheduled")
        late = db.get(ClassSession, target)
        late.starts_at, late.ends_at = START + timedelta(days=2), START + timedelta(days=2, hours=2)
        db.add(following)
        db.flush()
        db.add(SessionAttendance(session_id=following.id, student_id=moved))
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(days=2, minutes=5))
    roster = client.get(attendance(target), headers=auth(teacher)).json()["students"]
    assert moved in {row["student_id"] for row in roster}
    with factory() as db:
        assert ScheduleRepository(db).get_first_unfinished_assignment(
            student_id=moved, grade=12, now=START + timedelta(days=2, minutes=5)).current.id == target
    assert client.put(f"/student/attendance/{target}/check-in", headers=auth(moved)).status_code == 200
    with factory() as db:
        assert db.get(SessionAttendance, (target, moved)) is not None


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_score_form_creation_waits_for_handover_before_locking_lesson(attendance_world):
    from app.models.assistant_shift import AssistantShift
    from app.models.score_form import ScoreForm, ScoreItem
    from app.modules.classes.score_forms.exceptions import FormUnavailable
    from app.modules.classes.score_forms.router import service
    from app.modules.classes.score_forms.schemas import Items
    from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository

    _, factory, _, (_, _, sid, _), _ = attendance_world
    with factory.begin() as db:
        staff = [User(full_name="[TEST] TG", phone_number=uuid4().hex, hashed_password="unused",
                      role=UserRole.TEACHING_ASSISTANT, must_change_password=False) for _ in range(2)]
        db.add_all(staff)
        db.flush()
        sender, recipient = (u.id for u in staff)
        class_id = db.get(ClassSession, sid).class_id
        db.get(Class, class_id).assistant_id = sender

    waiting = Event()

    def create():
        with factory() as db:
            # Signal just before the first staff lock (previously the FK check on INSERT).
            @event.listens_for(db, "after_begin")
            def watch(session, transaction, connection):
                @event.listens_for(connection, "before_cursor_execute")
                def before(conn, cursor, statement, parameters, context, executemany):
                    if statement.startswith("INSERT INTO score_forms") or (
                        "FROM users" in statement and ("FOR SHARE" in statement or "LOCK IN SHARE MODE" in statement)
                    ):
                        waiting.set()

            service(db, sender).add(sid, sender, Items(version=0, titles=["KT"]))

    try:
        with ThreadPoolExecutor(max_workers=1) as pool:
            with factory.begin() as db:
                shifts = ShiftRepository(db)
                shifts.lock_staff()
                task = pool.submit(create)
                assert waiting.wait(5)
                shifts.set_owner(sid, recipient, "cover")
            with pytest.raises(FormUnavailable):
                task.result(timeout=5)
        with factory() as db:
            assert db.get(AssistantShift, sid).assistant_id == recipient
            assert db.get(ScoreForm, sid) is None
    finally:
        with factory.begin() as db:
            db.execute(delete(ScoreItem).where(ScoreItem.session_id == sid))
            db.execute(delete(ScoreForm).where(ScoreForm.session_id == sid))
            db.execute(delete(AssistantShift).where(AssistantShift.session_id == sid))
            db.get(Class, class_id).assistant_id = None
            db.flush()
            db.execute(delete(User).where(User.id.in_([sender, recipient])))


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_score_submissions_serialize_per_student_and_advance_version(attendance_world):
    from app.models.score_form import ScoreForm, ScoreItem, ScoreMark

    client, factory, (teacher, _, _, regular, _, historical), (sid, *_), _ = attendance_world
    with factory.begin() as db:
        db.add(SessionAttendance(session_id=sid, student_id=regular))
        db.add(ScoreForm(session_id=sid, teacher_id=teacher))
        db.flush()
        item = ScoreItem(session_id=sid, title="Test")
        db.add(item)
        db.flush()
        item_id = item.id
    ready = Barrier(3, timeout=10)

    def send(uid, score):
        ready.wait()
        return client.put(f"/student/score-forms/{sid}", headers=auth(uid), json={
            "items": [item_id], "previous": [None], "scores": [score],
        }).status_code

    try:
        with ThreadPoolExecutor(max_workers=3) as workers:
            results = list(workers.map(send, [regular, regular, historical], [7, 8, 9]))
        assert sorted(results[:2]) == [204, 409]
        assert results[2] == 204
        with factory() as db:
            assert db.get(ScoreForm, sid).version == 3
            assert db.get(ScoreMark, (item_id, regular)).score == (7 if results[0] == 204 else 8)
            assert db.get(ScoreMark, (item_id, historical)).score == 9
    finally:
        with factory.begin() as db:
            db.execute(delete(ScoreMark).where(ScoreMark.item_id == item_id))
            db.execute(delete(ScoreItem).where(ScoreItem.id == item_id))
            db.execute(delete(ScoreForm).where(ScoreForm.session_id == sid))


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_batch_auth_never_shares_permissions_or_results(attendance_world, monkeypatch):
    import httpx

    from app.modules.dashboard.student.attendance.service import (
        StudentAttendanceService,
    )

    _, factory, (teacher, moved, pending, regular, late, historical), (origin, *_), _ = attendance_world
    stale = create_access_token({"id": regular, "access_version": 99}, timedelta(minutes=5))
    with factory.begin() as db:
        db.get(User, late).is_active = False
        db.add(SessionAbsence(session_id=origin, student_id=pending, pending=False))
    batches = []
    original = StudentAttendanceService.check_in_batch

    def track(service, ids, sid):
        batches.append(set(ids))
        return original(service, ids, sid)

    monkeypatch.setattr(StudentAttendanceService, "check_in_batch", track)
    monkeypatch.setattr(student_attendance_router, "BATCH_SECONDS", 0.2)

    async def exercise():
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as api:
            headers = [auth(i) for i in (regular, regular, moved, pending, late, teacher, historical)]
            headers.extend([{"Authorization": f"Bearer {stale}"}, {"Authorization": "Bearer invalid"}])
            replies = await asyncio.gather(*(api.put(f"/student/attendance/{origin}/check-in", headers=h)
                                             for h in headers))
            assert [r.status_code for r in replies] == [200, 200, 409, 409, 403, 403, 200, 401, 401]

    asyncio.run(exercise())
    assert batches == [{regular, moved, pending, historical}]
    with factory() as db:
        assert set(db.scalars(select(SessionAttendance.student_id).where(
            SessionAttendance.session_id == origin))) == {historical, regular}


def test_last_disconnect_skips_pending_read_and_allows_immediate_reconnect():
    async def exercise():
        calls = []
        tabs = [asyncio.create_task(shared_tick("roster", lambda: calls.append("old"), 0.03))
                for _ in range(5)]
        await asyncio.sleep(0)
        await asyncio.sleep(0)
        for tab in tabs:
            tab.cancel()
        await asyncio.gather(*tabs, return_exceptions=True)
        await shared_tick("roster", lambda: calls.append("new"), 0)
        await asyncio.sleep(0.05)
        assert calls == ["new"]

    asyncio.run(exercise())


def test_new_attendance_tab_cannot_join_read_started_before_correction():
    started = Event()
    release = Event()

    def slow_read():
        started.set()
        assert release.wait(timeout=5)
        return "old"

    async def exercise():
        old = asyncio.create_task(shared_tick("roster", slow_read, 0))
        try:
            assert await asyncio.to_thread(started.wait, 3)
            new = await asyncio.wait_for(shared_tick("roster", lambda: "corrected", 0), timeout=2)
            assert new == "corrected"
        finally:
            release.set()
            assert await old == "old"

    asyncio.run(exercise())


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_check_in_checks_transfer_progress_and_skips_lookup_without_it(attendance_world):
    from sqlalchemy import event

    client, factory, (_, _, _, regular, *_), (origin, target, *_), enrollment_id = attendance_world
    with factory.begin() as db:
        db.get(ClassEnrollment, enrollment_id).completed_through_teaching_week = 0
        previous = db.get(ClassSession, target)
        previous.starts_at = START - timedelta(days=1)
        previous.ends_at = previous.starts_at + timedelta(hours=1)
        previous.teaching_week = 2
        db.add(SessionAttendance(session_id=target, student_id=regular))

    path = f"/student/attendance/{origin}/check-in"
    assert client.put(path, headers=auth(regular)).status_code == 409
    with factory.begin() as db:
        assert db.get(SessionAttendance, (origin, regular)) is None
        db.delete(db.get(SessionAttendance, (target, regular)))
        db.get(ClassEnrollment, enrollment_id).completed_through_teaching_week = None

    engine = factory.kw["bind"]
    reads = []

    def count_reads(conn, cursor, statement, *args):
        if statement.lstrip().upper().startswith("SELECT"):
            reads.append(statement)

    event.listen(engine, "before_cursor_execute", count_reads)
    try:
        assert client.put(path, headers=auth(regular)).status_code == 200
    finally:
        event.remove(engine, "before_cursor_execute", count_reads)
    # Identity, student lock, lesson lock, state with progress, then assigned session ID.
    assert len(reads) == 5


def test_attendance_tabs_share_reads_and_receive_new_check_in(attendance_world, monkeypatch):
    _, factory, (teacher, _, _, regular, *_), (origin, *_), _ = attendance_world
    identity = LoginIdentity(teacher, 0, UserRole.TEACHER, False)
    monkeypatch.setattr(attendance_router, "stream_checks", 2)
    monkeypatch.setattr(attendance_router, "stream_check_interval", 0.01)
    calls = []
    original = TeacherAttendanceService.get_attendance

    def count(service, sid, **kwargs):
        calls.append(sid)
        return original(service, sid, **kwargs)

    monkeypatch.setattr(TeacherAttendanceService, "get_attendance", count)

    async def exercise():
        tabs = await asyncio.gather(*(attendance_router.stream_attendance(identity, origin, factory)
                                      for _ in range(5)))
        streams = [tab.body_iterator for tab in tabs]
        initial = await asyncio.gather(*(anext(stream) for stream in streams))
        assert len(set(initial)) == 1
        assert calls == [origin]
        await streams.pop().aclose()
        with factory.begin() as db:
            db.add(SessionAttendance(session_id=origin, student_id=regular))
        updates = await asyncio.gather(*(anext(stream) for stream in streams))
        assert len(set(updates)) == 1 and updates != initial[:4]
        rows = json.loads(updates[0].removeprefix("data: "))["students"]
        assert next(row for row in rows if row["student_id"] == regular)["present"]
        assert await asyncio.gather(*(anext(stream, None) for stream in streams)) == [None] * 4
        assert calls == [origin] * 3

    asyncio.run(exercise())


def test_birth_dates_are_only_returned_for_duplicate_names_in_the_same_roster(attendance_world):
    client, factory, (teacher, moved, pending, regular, _, historical), (origin, target, *_), _ = attendance_world
    with factory.begin() as db:
        db.get(Student, moved).date_of_birth = date(2008, 2, 1)
        db.get(Student, regular).date_of_birth = date(2008, 4, 3)
        db.get(Student, historical).date_of_birth = date(2008, 6, 5)
        db.get(User, regular).full_name = "[TEST] Trùng  tên"
        db.get(User, historical).full_name = "[TEST] Tên khác"

    headers = auth(teacher)
    origin_rows = client.get(attendance(origin), headers=headers).json()["students"]
    assert {row["student_id"]: row["date_of_birth"] for row in origin_rows} == {
        moved: "2008-02-01", pending: None, regular: "2008-04-03", historical: None,
    }
    target_rows = client.get(attendance(target), headers=headers).json()["students"]
    assert [(row["student_id"], row["date_of_birth"]) for row in target_rows] == [(moved, None)]


def test_attendance_note_persists_per_session_and_is_teacher_only(attendance_world, monkeypatch):
    client, _, (teacher, student, *_), (origin, target, _, cancelled), _ = attendance_world
    roster = attendance(origin)
    teacher_headers = auth(teacher)
    note = "[TEST] Ôn bài cũ\nNhắc làm bài 3."
    assert client.put(f"{roster}/note", headers=auth(student), json={"note": note}).status_code == 403
    assert client.put(f"{attendance(cancelled)}/note", headers=teacher_headers, json={"note": note}).status_code == 404
    assert client.put(f"{roster}/note", headers=teacher_headers, json={"note": note}).status_code == 204
    assert client.get(roster, headers=teacher_headers).json()["note"] == note
    assert client.get(attendance(target), headers=teacher_headers).json()["note"] is None
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.put(f"{roster}/close", headers=teacher_headers).status_code == 204
    assert client.put(f"{roster}/note", headers=teacher_headers, json={"note": ""}).status_code == 204
    assert client.get(roster, headers=teacher_headers).json()["note"] is None


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_attendance_student_note_is_scoped_to_student_and_session(attendance_world):
    client, _, (teacher, moved, pending, regular, late, _), (origin, target, *_), _ = attendance_world
    headers = auth(teacher)
    origin_path = attendance(origin)
    note_path = f"{origin_path}/{moved}/note"
    note = "[TEST] Mang vở bài tập buổi sau"
    assert client.put(note_path, headers=auth(moved), json={"note": note}).status_code == 403
    assert client.put(f"{origin_path}/{late}/note", headers=headers, json={"note": note}).status_code == 409
    assert client.put(note_path, headers=headers, json={"note": note}).status_code == 204
    assert client.put(f"{origin_path}/{regular}/status", headers=headers, json={"status": "present"}).status_code == 204
    rows = {row["student_id"]: row for row in client.get(origin_path, headers=headers).json()["students"]}
    assert rows[moved]["note"] == note
    assert rows[pending]["note"] is None and rows[regular]["present"]
    assert client.get(attendance(target), headers=headers).json()["students"][0]["note"] is None
    updated_note = "[TEST] Đã nhắc trực tiếp"
    assert client.put(note_path, headers=headers, json={"note": updated_note}).status_code == 204
    assert next(row for row in client.get(origin_path, headers=headers).json()["students"] if row["student_id"] == moved)["note"] == updated_note
    assert client.put(note_path, headers=headers, json={"note": ""}).status_code == 204
    assert next(row for row in client.get(origin_path, headers=headers).json()["students"] if row["student_id"] == moved)["note"] is None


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
        "absent": False, "destination": None, "destination_session_id": None,
        "can_mark_after_close": False, "removal_id": None, "previous_session_label": None, "date_of_birth": None, "note": None,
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
            SessionAbsence.pending.is_(False),
        )).all()) == {(origin, pending), (target, moved)}
        assert db.get(SessionAbsence, (origin, regular)).pending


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
    destination = attendance(target)
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.get(f"{destination}/addition-candidates", headers=auth(regular)).status_code == 403
    candidates = {row["student_id"]: row for row in client.get(f"{destination}/addition-candidates", headers=headers).json()}
    assert moved not in candidates and candidates[regular]["attended_sessions"] == []
    assert candidates[regular]["origins"][0]["original_session_id"] == origin
    request = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": []}
    path = f"{destination}/{regular}/addition"
    with ThreadPoolExecutor(max_workers=2) as pool:
        if factory.kw["bind"].dialect.name == "mysql":
            from app.core import error_middleware

            failures = []
            log_error = error_middleware.log_unhandled_request

            def capture(method, route, exc):
                cause = getattr(exc, "orig", exc)
                code = cause.args[0] if cause.args and isinstance(cause.args[0], int) else None
                failures.append((route, type(exc).__name__, code))
                log_error(method, route, exc)

            monkeypatch.setattr(error_middleware, "log_unhandled_request", capture)
            calls = [pool.submit(client.put, path, headers=headers, json=request) for _ in range(2)]
            assert [call.result().status_code for call in calls] == [204, 204], failures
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
    request = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": [future]}
    path = f"{destination}/{regular}/addition"
    assert client.put(path, headers=headers, json=request).json()["detail"]["code"] == "ATTENDED_WEEK"
    request["acknowledged_session_ids"] = [origin]
    assert client.put(path, headers=headers, json=request).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (origin, regular)) is not None
        assert db.get(SessionAttendance, (target, regular)) is None

    def billed():
        with factory.begin() as db:
            for lesson_id in (origin, target):
                db.get(ClassSession, lesson_id).attendance_closed_at = START + timedelta(hours=3)
        with factory() as db:
            rows = TuitionRepository(db).attended(START - timedelta(days=1), START + timedelta(days=2), regular)
        with factory.begin() as db:
            db.get(ClassSession, target).attendance_closed_at = None
        return [row.id for row in rows]

    # Có mặt ở lớp mình rồi vắng ở ca được thêm vào: vẫn tính buổi đã học.
    assert billed() == [origin]
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.put(f"{destination}/{regular}/present", headers=headers).status_code == 204
    # Có mặt cả hai ca cùng bài: tính cả hai, cô tự chỉnh nếu trùng.
    assert billed() == [origin, target]
    # Cô thấy trùng thì ghi Vắng ở buổi gốc, dù em đã chuyển đi.
    assert client.put(f"{source}/{regular}/status", headers=headers, json={"status": "absent"}).status_code == 204
    assert billed() == [target]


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


def test_only_teacher_can_correct_an_explicit_absence(attendance_world, monkeypatch):
    client, factory, (teacher, moved, _, regular, *_), (origin, target, *_), _ = attendance_world
    teacher_headers, student_headers = auth(teacher), auth(regular)
    roster = attendance(origin)
    status = f"{roster}/{regular}/status"
    check_in = f"/student/attendance/{origin}/check-in"
    current = "/student/attendance/current"

    assert client.put(status, headers=student_headers, json={"status": "absent"}).status_code == 403
    assert client.put(f"{roster}/{moved}/status", headers=teacher_headers, json={"status": "absent"}).status_code == 409
    assert client.put(check_in, headers=student_headers).status_code == 200
    for _ in range(2):
        assert client.put(status, headers=teacher_headers, json={"status": "absent"}).status_code == 204
    row = next(row for row in client.get(roster, headers=teacher_headers).json()["students"] if row["student_id"] == regular)
    assert row["absent"] and not row["present"]
    assert client.get(current, headers=student_headers).json()["lesson"]["state"] == "absent"
    response = client.put(check_in, headers=student_headers)
    assert response.status_code == 409 and "Giáo viên đã ghi Vắng" in response.json()["detail"]
    with factory() as db:
        assert db.get(SessionAttendance, (origin, regular)) is None
        assert not db.get(SessionAbsence, (origin, regular)).pending

    assert client.put(status, headers=teacher_headers, json={"status": "pending"}).status_code == 204
    assert client.get(current, headers=student_headers).json()["lesson"]["state"] == "open"
    assert client.put(check_in, headers=student_headers).json()["lesson"]["state"] == "present"
    assert client.put(status, headers=teacher_headers, json={"status": "present"}).status_code == 204
    assert client.put(status, headers=teacher_headers, json={"status": "absent"}).status_code == 204

    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    assert client.put(f"{roster}/close", headers=teacher_headers).status_code == 204
    assert client.put(status, headers=teacher_headers, json={"status": "present"}).status_code == 204
    assert client.put(status, headers=teacher_headers, json={"status": "pending"}).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (origin, regular)) is None
        assert db.get(SessionAbsence, (origin, regular)).pending


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_teacher_can_correct_a_transfer_between_ended_sessions(attendance_world, monkeypatch):
    client, factory, (teacher, moved, _, regular, *_), (origin, target, future, *_), _ = attendance_world
    headers = auth(teacher)
    assert client.put(f"{attendance(target)}/{moved}/present", headers=headers).status_code == 204
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    path = f"{attendance(target)}/{moved}"
    assert client.get(f"{path}/transfer-options", headers=headers).status_code == 409
    result = client.get(f"{path}/transfer-options?allow_present_correction=true&allow_ended_sessions=true", headers=headers).json()
    choice = next(option for option in result["options"] if option["session_id"] == origin)
    assert choice["closed"] and result["present_in_current_session"]
    assert any(option["session_id"] == future and not option["closed"] for option in result["options"])
    transfer = {"original_session_id": origin, "target_session_id": origin,
                "expected_target_starts_at": choice["starts_at"], "expected_target_ends_at": choice["ends_at"],
                "allow_ended_sessions": True, "clear_current_presence": True}
    assert client.put(f"{path}/transfer", headers=headers, json=transfer).status_code == 204
    rows = {row["student_id"]: row for row in client.get(attendance(origin), headers=headers).json()["students"]}
    assert rows[moved]["can_mark_after_close"] and not rows[moved]["present"] and not rows[moved]["absent"]
    assert rows[regular]["absent"]
    assert client.put(f"/student/attendance/{origin}/check-in", headers=auth(moved)).status_code == 409
    assert client.put(f"{attendance(origin)}/{moved}/status", headers=headers, json={"status": "present"}).status_code == 204
    with factory() as db:
        assert db.get(SessionAttendance, (target, moved)) is None
        assert db.get(SessionAttendance, (origin, moved)) is not None
        assert db.get(SessionAbsence, (origin, regular)) is not None
        # Đính chính xong, học phí chỉ tính một buổi ở buổi em thực học.
        from app.modules.finance.teacher.repository import TuitionRepository
        billed = TuitionRepository(db).attended(START - timedelta(days=60), START + timedelta(days=60), moved)
        assert [row.id for row in billed] == [origin]


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
def test_student_can_check_in_when_teacher_sets_pending_in_assigned_session(attendance_world, monkeypatch):
    client, factory, (teacher, moved, *_), (_, target, *_), _ = attendance_world
    teacher_headers, student_headers = auth(teacher), auth(moved)
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(minutes=10))
    roster = attendance(target)
    assert client.get(roster, headers=teacher_headers).json()["can_mark"]
    assert client.put(f"{roster}/{moved}/status", headers=teacher_headers, json={"status": "pending"}).status_code == 204
    monkeypatch.setattr(clock, "center_local_now", lambda: NOW)
    assert client.get("/student/attendance/current", headers=student_headers).json()["lesson"]["state"] == "open"
    for _ in range(2):
        response = client.put(f"/student/attendance/{target}/check-in", headers=student_headers)
        assert response.status_code == 200 and response.json()["lesson"]["state"] == "present"
    row = next(item for item in client.get(roster, headers=teacher_headers).json()["students"] if item["student_id"] == moved)
    assert row["present"] and not row["absent"]
    with factory() as db:
        assert db.get(SessionAttendance, (target, moved)) is not None
        assert db.get(SessionAbsence, (target, moved)) is None


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")),
], indirect=True)
@pytest.mark.parametrize("move_from_origin", [False, True], ids=["transfer-into-session", "correct-wrong-presence"])
def test_future_session_allows_transfers_but_no_attendance_or_notes(attendance_world, monkeypatch, move_from_origin):
    client, factory, (teacher, _, _, student, *_), (origin, target, *_), _ = attendance_world
    teacher_headers, student_headers = auth(teacher), auth(student)
    destination = attendance(target)
    status = f"{destination}/{student}/status"
    start = START + timedelta(minutes=10)
    end = start + timedelta(hours=2)
    monkeypatch.setattr(clock, "center_local_now", lambda: start - timedelta(seconds=1))
    note = {"note": "[TEST] Ghi sau giờ"}

    if move_from_origin:
        assert client.put(f"{attendance(origin)}/{student}/present", headers=teacher_headers).status_code == 204
        assert client.put(f"{attendance(origin)}/{student}/transfer", headers=teacher_headers, json={
            "original_session_id": origin, "target_session_id": target, "clear_current_presence": True,
            "allow_ended_sessions": True, "expected_target_starts_at": start.isoformat(),
            "expected_target_ends_at": end.isoformat(),
        }).status_code == 204
    else:
        candidates = client.get(f"{destination}/addition-candidates", headers=teacher_headers).json()
        assert next(item for item in candidates if item["student_id"] == student)["origins"][0]["original_session_id"] == origin
        request = {"original_session_id": origin, "expected_current_session_id": origin, "acknowledged_session_ids": []}
        for _ in range(2):
            assert client.put(f"{destination}/{student}/addition", headers=teacher_headers, json=request).status_code == 204

    roster = client.get(destination, headers=teacher_headers).json()
    row = next(item for item in roster["students"] if item["student_id"] == student)
    assert roster["can_add"] and not roster["can_mark"] and not roster["note"]
    assert row["assignment"] == "transferred_in" and not row["present"] and not row["absent"] and not row["note"]
    for value in ("present", "absent", "pending"):
        response = client.put(status, headers=teacher_headers, json={"status": value})
        assert response.status_code == 409 and response.json()["detail"]["code"] == "SESSION_NOT_STARTED"
    for path in (f"{destination}/note", f"{destination}/{student}/note"):
        response = client.put(path, headers=teacher_headers, json=note)
        assert response.status_code == 409 and response.json()["detail"]["code"] == "SESSION_NOT_STARTED"
    check_in = f"/student/attendance/{target}/check-in"
    assert client.put(check_in, headers=student_headers).status_code == 409
    with factory() as db:
        assert db.get(SessionAttendance, (target, student)) is None
        assert db.get(SessionAbsence, (target, student)) is None
        assert db.get(SessionsTransfer, (student, origin)).attendance_addition is None

    monkeypatch.setattr(clock, "center_local_now", lambda: start)
    assert client.get(destination, headers=teacher_headers).json()["can_mark"]
    assert client.put(check_in, headers=student_headers).json()["lesson"]["state"] == "present"

    monkeypatch.setattr(clock, "center_local_now", lambda: end)
    assert client.put(status, headers=teacher_headers, json={"status": "absent"}).status_code == 204
    assert client.put(check_in, headers=student_headers).status_code == 409
    assert client.put(f"{destination}/note", headers=teacher_headers, json=note).status_code == 204
    assert client.put(f"{destination}/{student}/note", headers=teacher_headers, json=note).status_code == 204
    final = client.get(destination, headers=teacher_headers).json()
    row = next(item for item in final["students"] if item["student_id"] == student)
    assert final["can_mark"] and final["closed_at"] and final["note"] == note["note"]
    assert row["absent"] and not row["present"] and row["note"] == note["note"]


def test_teacher_can_transfer_an_absent_student_and_keep_the_source_row(attendance_world):
    client, _, (teacher, _, _, regular, *_), (origin, target, *_), _ = attendance_world
    headers = auth(teacher)
    source = attendance(origin)
    target_path = attendance(target)
    assert client.put(f"{source}/{regular}/status", headers=headers, json={"status": "absent"}).status_code == 204
    options = client.get(f"{source}/{regular}/transfer-options", headers=headers).json()
    option = next(row for row in options["options"] if row["session_id"] == target)
    assert client.put(f"{source}/{regular}/transfer", headers=headers, json={
        "original_session_id": origin, "target_session_id": target,
        "expected_target_starts_at": option["starts_at"], "expected_target_ends_at": option["ends_at"],
    }).status_code == 204
    assert client.put(f"{target_path}/{regular}/status", headers=headers, json={"status": "present"}).status_code == 204
    original_row = next(row for row in client.get(source, headers=headers).json()["students"] if row["student_id"] == regular)
    target_row = next(row for row in client.get(target_path, headers=headers).json()["students"] if row["student_id"] == regular)
    assert original_row["assignment"] == "transferred_out" and original_row["absent"] and original_row["destination"]
    assert target_row["assignment"] == "transferred_in" and target_row["present"]


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_duplicate_student_requests_create_one_presence(attendance_world):
    client, factory, (_, _, _, regular, *_), (origin, *_), _ = attendance_world
    url = f"/student/attendance/{origin}/check-in"
    with ThreadPoolExecutor(max_workers=6) as pool:
        requests = [pool.submit(client.put, url, headers=auth(regular)) for _ in range(6)]
        for request in requests:
            assert request.result().json()["lesson"]["state"] == "present"
    with factory() as db:
        assert db.get(SessionAttendance, (origin, regular)) is not None
        assert db.get(SessionAbsence, (origin, regular)) is None


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
@pytest.mark.parametrize("check_first", [True, False])
def test_student_check_in_races_transfer(attendance_world, monkeypatch, check_first):
    client, factory, (_, _, _, regular, *_), (origin, target, *_), enrollment = attendance_world
    locked, competing = Event(), Event()
    original = ScheduleRepository.lock_student_grade

    def lock(repo, uid):
        if locked.is_set():
            competing.set()
            return original(repo, uid)
        grade = original(repo, uid)
        locked.set()
        assert competing.wait(5)
        return grade

    monkeypatch.setattr(ScheduleRepository, "lock_student_grade", lock)

    def check():
        return client.put(f"/student/attendance/{origin}/check-in", headers=auth(regular))

    def transfer():
        return client.put(f"/schedule/temporary-transfers/{origin}", headers=auth(regular), json={
            "expected_enrollment_id": enrollment, "expected_current_session_id": origin, "target_session_id": target,
            "expected_target_starts_at": (START + timedelta(minutes=10)).isoformat(),
            "expected_target_ends_at": (START + timedelta(hours=2, minutes=10)).isoformat(),
        })

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(check if check_first else transfer)
        assert locked.wait(5)
        second = pool.submit(transfer if check_first else check)
        assert first.result().status_code == 200
        assert second.result().status_code == 409
    with factory() as db:
        assert (db.get(SessionAttendance, (origin, regular)) is not None) == check_first
        assert (db.get(SessionsTransfer, (regular, origin)) is not None) != check_first


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_different_students_share_lesson_lock(attendance_world, monkeypatch):
    client, factory, (_, _, pending, regular, *_), (origin, *_), _ = attendance_world
    both_locked = Barrier(2)
    original = StudentAttendanceRepository.lock_lesson

    def lock(repo, sid):
        lesson = original(repo, sid)
        both_locked.wait(timeout=5)
        return lesson

    monkeypatch.setattr(StudentAttendanceRepository, "lock_lesson", lock)
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(client.put, f"/student/attendance/{origin}/check-in", headers=auth(uid))
                    for uid in (regular, pending)]
        assert [r.result().status_code for r in requests] == [200, 200]
    with factory() as db:
        assert all(db.get(SessionAttendance, (origin, uid)) for uid in (regular, pending))


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
@pytest.mark.parametrize("check_first", [True, False])
def test_check_in_and_end_of_lesson_snapshot(attendance_world, monkeypatch, check_first):
    client, factory, (teacher, _, _, regular, *_), (origin, *_), _ = attendance_world
    end = START + timedelta(hours=2)
    holding, competing = Event(), Event()
    record = StudentAttendanceRepository.record_presence
    finalize = TeacherAttendanceService._finalize_if_ended
    lock_lesson = StudentAttendanceRepository.lock_lesson
    get_session = TeacherAttendanceRepository.get_session

    def pause_first():
        holding.set()
        assert competing.wait(5)

    def mark(repo, *args):
        pause_first()
        return record(repo, *args)

    def close(service, *args):
        pause_first()
        return finalize(service, *args)

    def wait_for_close(repo, sid):
        competing.set()
        return lock_lesson(repo, sid)

    def wait_for_mark(repo, sid, **options):
        competing.set()
        return get_session(repo, sid, **options)

    if check_first:
        monkeypatch.setattr(StudentAttendanceRepository, "record_presence", mark)
        monkeypatch.setattr(TeacherAttendanceRepository, "get_session", wait_for_mark)
    else:
        monkeypatch.setattr(clock, "center_local_now", lambda: end)
        monkeypatch.setattr(TeacherAttendanceService, "_finalize_if_ended", close)
        monkeypatch.setattr(StudentAttendanceRepository, "lock_lesson", wait_for_close)

    check = (f"/student/attendance/{origin}/check-in", auth(regular))
    finish = (f"{attendance(origin)}/close", auth(teacher))
    first, second = (check, finish) if check_first else (finish, check)
    with ThreadPoolExecutor(max_workers=2) as pool:
        one = pool.submit(client.put, first[0], headers=first[1])
        assert holding.wait(5)
        monkeypatch.setattr(clock, "center_local_now", lambda: end)
        two = pool.submit(client.put, second[0], headers=second[1])
        assert (one.result().status_code, two.result().status_code) == ((200, 204) if check_first else (204, 409))
    with factory() as db:
        assert db.get(ClassSession, origin).attendance_closed_at == end
        assert (db.get(SessionAttendance, (origin, regular)) is not None) == check_first
        assert (db.get(SessionAbsence, (origin, regular)) is not None) != check_first


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_teacher_absence_wins_against_concurrent_student_check_in(attendance_world):
    client, factory, (teacher, _, _, regular, *_), (origin, *_), _ = attendance_world
    with ThreadPoolExecutor(max_workers=2) as pool:
        staff = pool.submit(client.put, f"{attendance(origin)}/{regular}/status", headers=auth(teacher), json={"status": "absent"})
        student = pool.submit(client.put, f"/student/attendance/{origin}/check-in", headers=auth(regular))
        assert staff.result().status_code == 204
        assert student.result().status_code in (200, 409)
    with factory() as db:
        assert db.get(SessionAttendance, (origin, regular)) is None
        assert not db.get(SessionAbsence, (origin, regular)).pending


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


def test_month_export_matches_roster_states(attendance_world, monkeypatch):
    from io import BytesIO

    from openpyxl import load_workbook

    client, factory, (teacher, moved, pending, regular, late, historical), (origin, target, *_), _ = attendance_world
    assert client.put(f"{attendance(origin)}/{regular}/present", headers=auth(teacher)).status_code == 204
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    with factory() as db:
        class_id = db.get(ClassSession, origin).class_id

    url = f"/teacher/classes/{class_id}/attendance/export"
    response = client.get(url, params={"month": "2026-12"}, headers=auth(teacher))
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert "filename*=UTF-8''" in response.headers["content-disposition"]

    sheet = load_workbook(BytesIO(response.content)).active
    assert sheet["D2"].value.startswith("Buổi 1\n08/12")
    rows = {sheet.cell(row=row, column=2).value: row for row in range(3, sheet.max_row + 1) if sheet.cell(row=row, column=2).value}
    cell = {code: sheet.cell(row=row, column=4) for code, row in rows.items()}
    assert set(rows) == {f"HS{student}" for student in (moved, pending, regular, historical)}  # Em vào lớp sau buổi học không có tên.
    assert cell[f"HS{regular}"].value == "Có mặt"
    assert cell[f"HS{historical}"].value == "Có mặt"
    assert cell[f"HS{pending}"].value == "Vắng"
    assert cell[f"HS{moved}"].value == "Đổi buổi" and "Học buổi:" in cell[f"HS{moved}"].comment.text
    assert sheet.cell(row=rows[f"HS{regular}"], column=5).value == 1

    totals = "/teacher/classes/attendance/monthly-totals"
    report = client.get(totals, params={"month": "2026-12"}, headers=auth(teacher)).json()
    summary = next(row for row in report if row["class_id"] == class_id)
    # Pending vắng ở buổi gốc, moved vắng ở buổi đích. Mỗi em chỉ tính một lần.
    assert (summary["present"], summary["absent"]) == (2, 2)
    january = client.get(totals, params={"month": "2027-01"}, headers=auth(teacher)).json()
    assert all(not row["present"] and not row["absent"] for row in january)
    assert client.get(totals, params={"month": "2026-13"}, headers=auth(teacher)).status_code == 422
    assert client.get(totals, params={"month": "2026-12"}, headers=auth(regular)).status_code == 403

    empty = client.get(url, params={"month": "2027-01"}, headers=auth(teacher))
    assert empty.status_code == 200
    assert load_workbook(BytesIO(empty.content)).active["A3"].value == "Tháng này lớp chưa có buổi đã diễn ra."
    assert client.get(url, params={"month": "2026-13"}, headers=auth(teacher)).status_code == 422
    assert client.get("/teacher/classes/999999/attendance/export", params={"month": "2026-12"}, headers=auth(teacher)).status_code == 404
    assert client.get(url, params={"month": "2026-12"}, headers=auth(regular)).status_code == 403


def test_missed_lesson_counts_as_absent_until_the_makeup_is_attended(attendance_world, monkeypatch):
    client, factory, (teacher, moved, *_), (origin, target, *_), _ = attendance_world
    headers = auth(teacher)
    with factory.begin() as db:
        # Vắng ca gốc rồi được xếp học bù ở ca hai ngày sau.
        class_id = db.get(ClassSession, origin).class_id
        db.get(ClassSession, origin).attendance_closed_at = START + timedelta(hours=2)
        db.add(SessionAbsence(session_id=origin, student_id=moved, pending=False))
        makeup = db.get(ClassSession, target)
        makeup.starts_at, makeup.ends_at = START + timedelta(days=2), START + timedelta(days=2, hours=2)

    def totals(path):
        rows = client.get(f"/teacher/classes/attendance/{path}", params={"month": "2026-12"}, headers=headers).json()
        row = next(item for item in rows if item["class_id"] == class_id)
        return row["present"], row["absent"]

    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    before = totals("monthly-totals")
    assert before == totals("weekly-totals")  # Trang chủ và báo cáo tháng phải ra cùng một số.
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(days=2, minutes=5))
    assert client.put(f"{attendance(target)}/{moved}/present", headers=headers).status_code == 204
    assert totals("monthly-totals") == (before[0] + 1, before[1] - 1)


def test_month_export_keeps_names_as_text_and_bounds_month(attendance_world, monkeypatch):
    from io import BytesIO

    from openpyxl import load_workbook

    client, factory, (teacher, _, _, regular, *_), (origin, *_), _ = attendance_world
    with factory.begin() as db:
        db.get(User, regular).full_name = "=1+1"
        class_id = db.get(ClassSession, origin).class_id
    monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
    url = f"/teacher/classes/{class_id}/attendance/export"
    sheet = load_workbook(BytesIO(client.get(url, params={"month": "2026-12"}, headers=auth(teacher)).content)).active
    names = [sheet.cell(row=row, column=3) for row in range(3, sheet.max_row + 1)]
    formula = next(cell for cell in names if cell.value == "=1+1")
    assert formula.data_type == "s"
    for month in ("0000-01", "1999-12", "2100-01", "9999-12"):
        assert client.get(url, params={"month": month}, headers=auth(teacher)).status_code == 422


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_concurrent_dashboard_reminders_deliver_once(attendance_world):
    from app.models.notification import Notification

    client, factory, (teacher, _, _, student, *_), (origin, target, *_), _ = attendance_world
    with factory.begin() as db:
        for week, sid in enumerate((origin, target), 1):
            session = db.get(ClassSession, sid)
            session.teaching_week = week
            session.attendance_closed_at = NOW
            db.add(SessionAbsence(session_id=sid, student_id=student, pending=False))
    path = "/teacher/dashboard/attention"
    items = client.get(path, headers=auth(teacher)).json()["students"]
    version = next(item["version"] for item in items if item["id"] == student)
    barrier = Barrier(2)

    def send(_):
        barrier.wait(timeout=5)
        return client.put(f"{path}/{student}/reminder", headers=auth(teacher), json={"version": version}).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(send, range(2))) == [204, 204]
    with factory() as db:
        assert len(db.scalars(select(Notification).where(
            Notification.user_id == student, Notification.topic.like("coach:%")
        )).all()) == 1


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
@pytest.mark.parametrize("lock_lesson", ["attendance", "transfer"])
def test_assistant_session_lock_follows_class_edit_order(attendance_world, lock_lesson):
    """Class edits lock the class, then its lessons. Assistant writes must not take them in reverse."""
    import threading

    _, factory, _, (origin, *_), _ = attendance_world
    with factory.begin() as db:
        lesson = db.get(ClassSession, origin)
        assistant = User(full_name="[TEST] trợ giảng", phone_number=uuid4().hex[:20], hashed_password="unused",
                         role=UserRole.TEACHING_ASSISTANT, must_change_password=False)
        db.add(assistant)
        db.flush()
        assistant_id, class_id = assistant.id, lesson.class_id
        db.get(Class, class_id).assistant_id = assistant_id
    class_locked, errors = Event(), []

    def edit_class():
        try:
            with factory.begin() as db:
                db.execute(select(Class.id).where(Class.id == class_id).with_for_update())
                class_locked.set()
                time.sleep(0.4)  # The assistant request arrives while the class is held.
                db.execute(select(ClassSession.id).where(ClassSession.class_id == class_id).with_for_update())
        except Exception as exc:  # pragma: no cover - reported below
            errors.append(exc)

    editor = threading.Thread(target=edit_class)
    editor.start()
    try:
        assert class_locked.wait(5)
        with factory.begin() as db:
            if lock_lesson == "attendance":
                assert TeacherAttendanceRepository(db, assistant=assistant_id).get_session(origin, lock=True) is not None
            else:
                assert TemporaryTransferRepository(db).managed_sessions([origin], assistant_id, lock=True) == {origin}
    finally:
        editor.join()
        with factory.begin() as db:
            db.get(Class, class_id).assistant_id = None
            db.execute(delete(User).where(User.id == assistant_id))
    assert errors == []


@pytest.mark.parametrize("attendance_world", [
    "sqlite",
    pytest.param("mysql", marks=pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="local MySQL")),
], indirect=True)
def test_closed_tuition_first_receipt_and_correction(attendance_world, monkeypatch):
    from app.models.tuition import AttendanceCharge, TuitionCharge, TuitionRate, TuitionReceipt

    client, factory, (teacher, _, _, uid, *_), (origin, *_), _ = attendance_world
    headers = auth(teacher)
    root = "/teacher/finance"
    url = root + "?period=2026-12-01&received_period=2026-12-01"
    path = f"{attendance(origin)}/{uid}/status"

    def row():
        return next(r for r in client.get(url, headers=headers).json()["charges"] if r["student_id"] == uid)

    def mark(status):
        assert client.put(path, headers=headers, json={"status": status}).status_code == 204

    try:
        mark("present")
        assert not any(r["student_id"] == uid for r in client.get(url, headers=headers).json()["charges"])
        monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
        for _ in range(2):
            assert client.put(attendance(origin) + "/close", headers=headers).status_code == 204
        assert row()["missing"] and row()["lessons"][0]["amount"] is None
        with factory.begin() as db:
            db.add(TuitionRate(teacher_id=teacher, scope="grade", target=12, kind="fixed",
                               value=220000, starts_on=date(2026, 12, 1)))
        assert row()["amount"] == 220000 and row()["id"] is None
        body = dict(period="2026-12-01", student_id=uid, previous_paid=0, expected=220000,
                    amount=220000, received_on="2026-12-08", method="cash", client_key=str(uuid4()))
        endpoint = root + "/attendance/receipts"
        assert client.post(endpoint, headers=auth(uid), json=body).status_code == 403
        assert client.post(endpoint, headers=headers, json=dict(body, expected=210000)).status_code == 409
        if factory.kw["bind"].dialect.name == "mysql":
            with ThreadPoolExecutor(max_workers=2) as pool:
                codes = list(pool.map(lambda data: client.post(endpoint, headers=headers, json=data).status_code,
                                      [body, dict(body, client_key=str(uuid4()))]))
            assert sorted(codes) == [204, 409]
            if codes[0] != 204:
                body["client_key"] = client.get(url, headers=headers).json()["receipts"][0]["id"]
        assert client.post(endpoint, headers=headers, json=body).status_code == 204
        assert client.post(endpoint, headers=headers, json=body).status_code == 204
        assert row()["paid"] == 220000
        assert client.put(root + f"/charges/{row()['id']}", headers=headers,
                          json={"previous_amount": 220000, "amount": 250000}).status_code == 404
        for status in ("absent", "pending"):
            mark(status)
            assert row()["amount"] == 0 and row()["paid"] == 220000 and row()["lessons"] == []
        mark("present")
        assert row()["amount"] == row()["paid"] == 220000
        cancel = root + f"/charges/{row()['id']}/receipts/{body['client_key']}/cancel"
        assert client.put(cancel, headers=headers, json={"reason": "Nhầm phiếu"}).status_code == 204
        assert row()["paid"] == 0
        assert client.post(endpoint, headers=headers, json=body).status_code == 409
    finally:
        with factory.begin() as db:
            ids = select(TuitionCharge.id).where(TuitionCharge.teacher_id == teacher)
            db.execute(delete(TuitionReceipt).where(TuitionReceipt.charge_id.in_(ids)))
            db.execute(delete(AttendanceCharge).where(AttendanceCharge.charge_id.in_(ids)))
            db.execute(delete(TuitionCharge).where(TuitionCharge.teacher_id == teacher))
            db.execute(delete(TuitionRate).where(TuitionRate.teacher_id == teacher))


def test_tuition_makeup_actual_month_original_grade_and_independent_lessons(attendance_world):
    from app.models.tuition import TuitionRate

    client, factory, (teacher, moved, _, regular, *_), (origin, target, future, cancelled), _ = attendance_world
    with factory.begin() as db:
        source = db.get(ClassSession, origin)
        source.starts_at = datetime(2026, 11, 30, 17)
        source.ends_at = source.starts_at + timedelta(hours=2)
        db.get(Class, db.get(ClassSession, target).class_id).grade = 11
        for sid in (origin, target, future, cancelled):
            lesson = db.get(ClassSession, sid)
            lesson.attendance_closed_at = lesson.ends_at
            db.add(SessionAttendance(student_id=moved, session_id=sid))
        db.add(SessionAttendance(student_id=regular, session_id=target))
        for scope, key, value in [("grade", 12, 220000), ("grade", 11, 200000), ("student", regular, 0)]:
            db.add(TuitionRate(teacher_id=teacher, scope=scope, target=key, kind="fixed",
                               value=value, starts_on=date(2026, 12, 1)))

    def month(m):
        url = f"/teacher/finance?period=2026-{m}-01&received_period=2026-{m}-01"
        return {r["student_id"]: r for r in client.get(url, headers=auth(teacher)).json()["charges"]}

    # Có mặt cả buổi gốc lẫn buổi học thay: tháng nào tính buổi của tháng đó.
    assert [lesson["session_id"] for lesson in month(11)[moved]["lessons"]] == [origin]
    data = month(12)
    assert data[moved]["amount"] == 420000 and len(data[moved]["lessons"]) == 2
    assert data[moved]["lessons"][0]["original_day"] == "2026-11-30"
    assert data[regular]["amount"] == 0 and not data[regular]["missing"]


def test_tuition_after_paid_month_edits_price_changes_and_withdrawal(attendance_world, monkeypatch):
    """1.4: chuyển lớp giữa tháng, sửa điểm danh tháng đã thu đủ, đổi đơn giá hồi tố, nghỉ học khi còn nợ hoặc thừa."""
    from app.models.tuition import AttendanceCharge, TuitionCharge, TuitionRate, TuitionReceipt
    from app.models.tuition_adjustment import TuitionAdjustment

    client, factory, (teacher, _, _, uid, _, owing), (origin, target, *_), _ = attendance_world
    headers = auth(teacher)
    root = "/teacher/finance"
    url = root + "?period=2026-12-01&received_period=2026-12-01"
    rates = root + "/rates"

    def rows():
        return {r["student_id"]: r for r in client.get(url, headers=headers).json()["charges"]}

    def rate(grade, value, **extra):
        revision = client.get(rates, headers=headers).json()["revision"]
        body = dict(scope="grade", target=grade, kind="fixed", value=value, starts_on="2026-12-01",
                    revision=revision, **extra)
        assert client.put(rates, headers=headers, json=body).status_code == 204

    def pay(student, amount, expected, previous_paid, expected_status=204):
        body = dict(period="2026-12-01", student_id=student, previous_paid=previous_paid, expected=expected,
                    amount=amount, received_on="2026-12-08", method="cash", client_key=str(uuid4()))
        assert client.post(root + "/attendance/receipts", headers=headers, json=body).status_code == expected_status

    def refund(student, amount, expected, previous_paid):
        body = dict(kind="refund", period="2026-12-01", student_id=student, expected=expected,
                    previous_paid=previous_paid, amount=amount, method="cash", occurred_on="2026-12-08",
                    reason="Trả lại tiền thừa khi nghỉ học", client_key=str(uuid4()))
        return client.post(root + "/adjustments", headers=headers, json=body).status_code

    try:
        monkeypatch.setattr(clock, "center_local_now", lambda: START + timedelta(hours=3))
        assert client.put(f"{attendance(origin)}/{uid}/status", headers=headers,
                          json={"status": "present"}).status_code == 204
        assert client.put(attendance(origin) + "/close", headers=headers).status_code == 204
        with factory.begin() as db:
            # Chuyển lớp giữa tháng: buổi sau học ở lớp khối 11.
            lesson = db.get(ClassSession, target)
            db.get(Class, lesson.class_id).grade = 11
            lesson.attendance_closed_at = lesson.ends_at
            db.add(SessionAttendance(student_id=uid, session_id=target))
        rate(12, 220000)
        rate(11, 200000)
        data = rows()
        assert data[uid]["amount"] == 420000 and len(data[uid]["lessons"]) == 2
        assert data[owing]["amount"] == 220000 and data[owing]["paid"] == 0
        pay(uid, 420000, 420000, 0)

        # Sửa điểm danh của tháng đã thu đủ: phần đã thu giữ nguyên, sổ hiện tiền thừa.
        assert client.put(f"{attendance(origin)}/{uid}/status", headers=headers,
                          json={"status": "absent"}).status_code == 204
        assert (rows()[uid]["amount"], rows()[uid]["paid"]) == (200000, 420000)

        # Đổi đơn giá hồi tố: số phải thu đổi theo, phiếu cũ không đổi; phiếu gửi theo số cũ bị từ chối.
        grade11 = next(r["id"] for r in client.get(rates, headers=headers).json()["rates"] if r["target"] == 11)
        rate(11, 150000, id=grade11)
        assert (rows()[uid]["amount"], rows()[uid]["paid"]) == (150000, 420000)
        pay(owing, 100000, 200000, 0, 409)
        rate(12, 250000, id=next(r["id"] for r in client.get(rates, headers=headers).json()["rates"]
                                  if r["target"] == 12))
        assert rows()[owing]["amount"] == 250000

        # Nghỉ học: còn nợ hoặc còn thừa vẫn ở trong sổ để thu tiếp hoặc hoàn lại.
        with factory.begin() as db:
            for student in (uid, owing):
                db.get(Student, student).withdrawn_at = START + timedelta(hours=2)
        data = rows()
        assert (data[owing]["amount"], data[owing]["paid"]) == (250000, 0)
        pay(owing, 100000, 250000, 0)
        assert rows()[owing]["paid"] == 100000
        assert refund(uid, 270001, 150000, 420000) == 409
        assert refund(uid, 270000, 150000, 420000) == 204
        assert (rows()[uid]["amount"], rows()[uid]["paid"]) == (150000, 150000)
        assert refund(uid, 1, 150000, 150000) == 409
    finally:
        with factory.begin() as db:
            ids = select(TuitionCharge.id).where(TuitionCharge.teacher_id == teacher)
            db.execute(delete(TuitionReceipt).where(TuitionReceipt.charge_id.in_(ids)))
            db.execute(delete(AttendanceCharge).where(AttendanceCharge.charge_id.in_(ids)))
            db.execute(delete(TuitionAdjustment).where(TuitionAdjustment.teacher_id == teacher))
            db.execute(delete(TuitionCharge).where(TuitionCharge.teacher_id == teacher))
            db.execute(delete(TuitionRate).where(TuitionRate.teacher_id == teacher))



@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_concurrent_insert_between_week_19_and_20(attendance_world):
    client, factory, (teacher, *_), (origin, *_), _ = attendance_world
    with factory.begin() as db:
        cid = db.get(ClassSession, origin).class_id
        for week, day in [(19, 10), (20, 12), (21, 13)]:
            start = datetime(2026, 12, day, 14)
            db.add(ClassSession(class_id=cid, teaching_week=week, topic=f"Bài {week}",
                                starts_at=start, ends_at=start + timedelta(hours=3)))
    headers = auth(teacher)
    slot = dict(day="2026-12-11", shift="afternoon")
    choices = client.get("/teacher/classes/slot/options", params=slot, headers=headers).json()
    assert next(r for r in choices if r["id"] == cid)["week"] == 20
    url = f"/teacher/classes/{cid}/sessions/insert"
    # Hai lần bấm khác nhau cùng lúc: lần sau thấy ca đã có buổi nên không thêm.
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post(url, headers=headers, json=dict(
            slot, expected_week=20, shifts_later=True, request_id=str(uuid4()))), range(2)))
    assert all(r.status_code == 200 for r in results), [r.text for r in results]
    assert sorted(r.json()["added_sessions"] for r in results) == [0, 1]
    with factory() as db:
        rows = db.scalars(select(ClassSession).where(ClassSession.class_id == cid,
                          ClassSession.teaching_week >= 19).order_by(ClassSession.starts_at)).all()
        from app.models.notification import Notification
        recipients = db.scalars(select(Notification.user_id).where(
            Notification.event_key == f"inserted-lesson:{rows[1].id}")).all()
        assert sorted(recipients) == sorted(attendance_world[2][1:5])
        assert [(r.teaching_week, r.topic) for r in rows] == [
            (19, "Bài 19"), (20, "Bài 20"), (21, "Bài 21"), (22, "Chưa cập nhật nội dung"),
        ]

@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_concurrent_weekly_changes(attendance_world):
    client, factory, (teacher, *_), (origin, *_), _ = attendance_world
    with factory() as db:
        cid = db.get(ClassSession, origin).class_id
    url = f"/teacher/classes/{cid}/weekly"
    headers = auth(teacher)
    revision = client.get(url, headers=headers).json()["revision"]
    data = dict(revision=revision, first="2026-12-11", last="2026-12-18",
                slots=[dict(weekday=5, shift="afternoon")])
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda mode: client.put(url, headers=headers,
                                json=dict(data, mode=mode)), ["append", "edit"]))
    assert sorted(r.status_code for r in results) == [200, 409], [r.text for r in results]
    with factory() as db:
        rows = db.scalars(select(ClassSession).where(ClassSession.class_id == cid,
                          ClassSession.schedule_kind == "weekly").order_by(ClassSession.starts_at)).all()
        assert [r.starts_at.day for r in rows] == [11, 18]
        from app.models.notification import Notification
        users = db.scalars(select(Notification.user_id).where(
            Notification.user_id.in_(attendance_world[2][1:]))).all()
        assert sorted(users) == sorted(attendance_world[2][1:5])


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_concurrent_grade_titles_cannot_diverge(attendance_world):
    client, factory, (teacher, *_), (origin, target, *_), _ = attendance_world
    with factory.begin() as db:
        for sid in (origin, target):
            db.get(ClassSession, sid).teaching_week = 8811
    def edit(sid):
        return client.put(f"/teacher/sessions/{sid}/topic", headers=auth(teacher),
                          json=dict(expected_week=8811, previous_topic="[TEST] attendance",
                                    topic=f"[TEST] new {sid}"))
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(edit, [origin, target]))
    assert sorted(r.status_code for r in results) == [204, 409], [r.text for r in results]
    with factory() as db:
        assert db.get(ClassSession, origin).topic == db.get(ClassSession, target).topic


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("attendance_world", ["mysql"], indirect=True)
def test_concurrent_close_one_destination(attendance_world):
    from app.models.notification import Notification

    client, factory, users, _, _ = attendance_world
    teacher, uid = users[0], users[-1]
    with factory.begin() as db:
        classes = [Class(name=f"[TEST] {uuid4().hex}", grade=12, starts_at=NOW - timedelta(days=5))
                   for _ in range(3)]
        db.add_all(classes)
        db.flush()
        ids = [c.id for c in classes]
        db.add(ClassEnrollment(student_id=uid, class_id=ids[0], starts_at=NOW - timedelta(days=2)))
    try:
        url = f"/teacher/classes/{ids[0]}/end"
        revision = client.get(url + "-preview", headers=auth(teacher)).json()["revision"]
        barrier = Barrier(2)
        def run(target):
            barrier.wait(timeout=10)
            return client.put(url, headers=auth(teacher), json=dict(reason="merge", revision=revision,
                              decisions=[dict(id=uid, outcome="transfer", target=target)]))
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(run, ids[1:]))
        assert sorted(r.status_code for r in results) == [200, 409], [r.text for r in results]
        with factory() as db:
            winner = next(cid for cid, r in zip(ids[1:], results) if r.status_code == 200)
            assert db.scalars(select(ClassEnrollment.class_id).where(
                ClassEnrollment.student_id == uid, ClassEnrollment.ends_at.is_(None))).one() == winner
            assert db.scalars(select(Notification).where(Notification.user_id == uid)).one().event_key.startswith(f"class-ended:{ids[0]}:")
    finally:
        with factory.begin() as db:
            db.execute(delete(ClassEnrollment).where(ClassEnrollment.class_id.in_(ids)))
            db.execute(delete(Class).where(Class.id.in_(ids)))


def test_class_assistant_reads_covered_lesson_but_only_duty_holder_marks(attendance_world):
    from app.models.assistant_shift import AssistantShift

    client, factory, (_, _, _, regular, *_), (origin, *_), _ = attendance_world
    with factory.begin() as db:
        main, cover = (User(full_name=f"[TEST] {name}", phone_number=uuid4().hex[:20], hashed_password="unused",
                            role=UserRole.TEACHING_ASSISTANT, must_change_password=False) for name in ("Chính", "Thay"))
        db.add_all([main, cover])
        db.flush()
        main_id, cover_id = main.id, cover.id
        db.get(Class, db.get(ClassSession, origin).class_id).assistant_id = main_id
        db.add(AssistantShift(session_id=origin, assistant_id=cover_id, kind="cover"))

    shown = client.get(attendance(origin), headers=auth(main_id))  # Trước đây trả 404 mãi.
    assert shown.status_code == 200
    body = shown.json()
    assert (body["handled_by"], body["can_mark"], body["can_add"]) == ("[TEST] Thay", False, False)
    assert client.put(f"{attendance(origin)}/{regular}/status", headers=auth(main_id),
                      json={"status": "present"}).status_code == 404
    duty = client.get(attendance(origin), headers=auth(cover_id)).json()
    assert duty["handled_by"] is None and duty["can_mark"] is True
    assert client.put(f"{attendance(origin)}/{regular}/status", headers=auth(cover_id),
                      json={"status": "present"}).status_code == 204


def test_dashboard_tasks_remind_session_closed_without_any_presence(attendance_world):
    from app.models.schedule import SessionAbsence, SessionAttendance

    client, factory, (teacher, moved, other, *_), (origin, *_), _ = attendance_world

    def unmarked():
        return client.get("/teacher/dashboard/tasks", headers=auth(teacher)).json()["attendance"]

    def edit(change):
        with factory.begin() as db:
            change(db, db.get(ClassSession, origin))

    def end(db, lesson, days=0):
        lesson.ends_at = NOW - timedelta(days=days, minutes=1)
        lesson.starts_at = lesson.ends_at - timedelta(hours=2)

    edit(end)
    edit(lambda db, lesson: db.query(SessionAttendance).filter_by(session_id=origin).delete())
    assert unmarked() == []  # Hết giờ nhưng chưa chốt danh sách Vắng.
    edit(lambda db, lesson: db.add_all(SessionAbsence(session_id=origin, student_id=uid) for uid in (moved, other)))
    assert [row["session_id"] for row in unmarked()] == [origin]
    edit(lambda db, lesson: end(db, lesson, 31))
    assert unmarked() == []
    edit(end)
    edit(lambda db, lesson: setattr(lesson, "status", "cancelled"))
    assert unmarked() == []
    edit(lambda db, lesson: setattr(lesson, "status", "scheduled"))
    edit(lambda db, lesson: db.add(SessionAttendance(session_id=origin, student_id=moved)))
    assert unmarked() == []  # Đã điểm danh dù chỉ một em.
