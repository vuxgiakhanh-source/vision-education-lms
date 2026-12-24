import os
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete
from sqlalchemy.orm import Session, sessionmaker

from app.core import clock
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import engine as local_engine
from app.database.database import get_session_factory
from app.main import app
from app.models.assistant_shift import AssistantShift
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance, SessionAttendanceNote, SessionsTransfer
from app.models.score_form import ScoreForm, ScoreItem, ScoreMark
from app.models.student import Student
from app.models.user import User

WEEKLY = "/teacher/schedule/weekly?week_start=2026-11-27"
UPCOMING = "/teacher/schedule/upcoming"
MONDAY = datetime(2026, 11, 23)


@pytest.fixture
def teacher_api(monkeypatch, sqlite_engine):
    engine = sqlite_engine

    with Session(engine) as db:
        for user_id, role, active, must_change in (
            (1, UserRole.TEACHER, True, False),
            (2, UserRole.STUDENT, True, False),
            (3, UserRole.TEACHER, False, False),
            (4, UserRole.TEACHER, True, True),
        ):
            db.add(User(
                id=user_id, role=role, full_name=f"User {user_id}", phone_number=str(user_id),
                hashed_password="unused", is_active=active, must_change_password=must_change,
            ))
        db.add_all([
            Class(id=1, name="12A", grade=12, starts_at=MONDAY),
            Class(id=2, name="11A", grade=11, starts_at=MONDAY),
        ])
        for session_id, class_id, starts_at, status in (
            (1, 1, MONDAY, "scheduled"),
            (2, 2, MONDAY, "scheduled"),
            (3, 1, MONDAY + timedelta(days=1), "cancelled"),
            (4, 2, MONDAY + timedelta(days=7), "scheduled"),
        ):
            db.add(ClassSession(
                id=session_id, class_id=class_id, topic="Nội dung buổi dạy", starts_at=starts_at,
                ends_at=starts_at + timedelta(hours=2), status=status,
            ))
        db.commit()

    session_factory = sessionmaker(bind=engine)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: session_factory)
    with TestClient(app) as client:
        yield client


def authorization(user_id=1):
    token = create_access_token({"id": user_id}, timedelta(minutes=1))
    return {"Authorization": f"Bearer {token}"}


def test_weekly_spans_grades_and_preserves_same_slot(teacher_api):
    response = teacher_api.get(WEEKLY, headers=authorization())
    assert response.status_code == 200
    assert response.json()["week_start"] == "2026-11-23"
    assert [(item["id"], item["class_name"], item["grade"]) for item in response.json()["sessions"]] == [
        (1, "12A", 12),
        (2, "11A", 11),
    ]


def test_upcoming_excludes_ongoing_and_cancelled_sessions(teacher_api, monkeypatch):
    monkeypatch.setattr(clock, "center_local_now", lambda: MONDAY + timedelta(minutes=1))
    assert teacher_api.get(UPCOMING, headers=authorization()).json()["id"] == 4
    monkeypatch.setattr(clock, "center_local_now", lambda: MONDAY + timedelta(days=8))
    assert teacher_api.get(UPCOMING, headers=authorization()).json() is None


def test_detail_reads_times_and_hides_cancelled_sessions(teacher_api):
    detail = teacher_api.get("/teacher/sessions/2", headers=authorization())
    assert detail.headers["cache-control"] == "no-store"
    assert detail.status_code == 200
    assert detail.json()["class_id"] == 2
    assert detail.json()["ends_at"] == "2026-11-23T02:00:00"
    assert teacher_api.get("/teacher/sessions/3", headers=authorization()).status_code == 404
    assert teacher_api.get("/teacher/sessions/999", headers=authorization()).status_code == 404


@pytest.mark.parametrize("user_id, expected_status", [(2, 403), (3, 403), (4, 403), (999, 401)])
def test_every_teacher_endpoint_checks_account(teacher_api, user_id, expected_status):
    for path in (WEEKLY, UPCOMING, "/teacher/sessions/1"):
        assert teacher_api.get(path, headers=authorization(user_id)).status_code == expected_status


ADJUSTMENT_URL = "/teacher/sessions"
SOURCE_START = MONDAY + timedelta(days=1, hours=14)
OTHER_START = MONDAY + timedelta(days=2, hours=18)


@pytest.fixture
def adjustment_api(teacher_api, monkeypatch):
    monkeypatch.setattr(clock, "center_local_now", lambda: MONDAY)
    session_factory = app.dependency_overrides[get_session_factory]()
    with session_factory.begin() as db:
        db.add(Student(user_id=2, grade=12))
        for session_id, class_id, start in ((5, 1, SOURCE_START), (6, 2, OTHER_START)):
            db.add(ClassSession(
                id=session_id, class_id=class_id, topic=f"Buổi {session_id}",
                teaching_week=17, starts_at=start, ends_at=start + timedelta(hours=3),
            ))
        db.add(SessionsTransfer(student_id=2, original_session_id=5, replacement_sessions_id=6))
    return teacher_api, session_factory


def session_time(start):
    return {"starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=3)).isoformat()}


def move_body(target_date="2026-12-01", target_shift="morning"):
    return {
        "expected_time": session_time(SOURCE_START),
        "target_date": target_date,
        "target_shift": target_shift,
    }


def swap_body():
    return {
        "other_session_id": 6,
        "expected_time": session_time(SOURCE_START),
        "expected_other_time": session_time(OTHER_START),
    }


def test_move_across_weeks_keeps_session_and_transfer_ids(adjustment_api):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/5/move"
    for _ in range(2):
        assert client.put(url, headers=authorization(), json=move_body()).status_code == 204
    assert client.get("/teacher/sessions/5", headers=authorization()).json()["starts_at"] == "2026-12-01T07:30:00"
    with session_factory() as db:
        session = db.get(ClassSession, 5)
        assert (session.class_id, session.teaching_week, session.topic) == (1, 17, "Buổi 5")
        assert session.ends_at.isoformat() == "2026-12-01T10:30:00"
        assert db.get(SessionsTransfer, (2, 5)).replacement_sessions_id == 6


def test_move_rejects_overlap_stale_snapshot_and_past(adjustment_api):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/5/move"
    overlap = client.put(url, headers=authorization(), json=move_body("2026-11-25", "evening"))
    assert overlap.status_code == 409
    stale = client.put(url, headers=authorization(), json={
        **move_body(), "expected_time": session_time(OTHER_START),
    })
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "SESSION_TIME_CHANGED"
    assert client.put(url, headers=authorization(), json=move_body("2026-11-22")).status_code == 409
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START


def test_swap_is_atomic_and_safe_to_retry(adjustment_api):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/5/swap"
    for _ in range(2):
        assert client.put(url, headers=authorization(), json=swap_body()).status_code == 204
    with session_factory() as db:
        source = db.get(ClassSession, 5)
        other = db.get(ClassSession, 6)
        assert (source.starts_at, source.ends_at, source.class_id) == (
            OTHER_START, OTHER_START + timedelta(hours=3), 1,
        )
        assert (other.starts_at, other.ends_at, other.class_id) == (
            SOURCE_START, SOURCE_START + timedelta(hours=3), 2,
        )
        assert db.get(SessionsTransfer, (2, 5)).replacement_sessions_id == 6


def test_swap_rejects_stale_or_attended_target_without_partial_update(adjustment_api):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/5/swap"
    same_session = client.put(url, headers=authorization(), json={**swap_body(), "other_session_id": 5})
    assert same_session.status_code == 422
    stale = client.put(url, headers=authorization(), json={
        **swap_body(), "expected_other_time": session_time(SOURCE_START),
    })
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "SESSION_TIME_CHANGED"
    with session_factory.begin() as db:
        db.add(SessionAttendance(student_id=2, session_id=6))
    assert client.put(url, headers=authorization(), json=swap_body()).status_code == 409
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START
        assert db.get(ClassSession, 6).starts_at == OTHER_START


def test_swap_within_same_class_is_rejected(adjustment_api):
    # Buổi cùng lớp luôn dạy theo thứ tự bài nên hoán đổi không đổi gì; báo lỗi thay vì "Đã lưu".
    client, session_factory = adjustment_api
    assert [client.get(f"/teacher/sessions/{session_id}", headers=authorization()).json()["class_id"]
            for session_id in (5, 6)] == [1, 2]
    with session_factory.begin() as db:
        other = db.get(ClassSession, 6)
        other.class_id = 1
        other.teaching_week = 18

    response = client.put(f"{ADJUSTMENT_URL}/5/swap", headers=authorization(), json=swap_body())
    assert response.status_code == 422 and "Dời buổi" in str(response.json()["detail"])
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START
        assert db.get(ClassSession, 6).starts_at == OTHER_START


def test_move_keeps_week_and_pending_transfer_follows_lesson(adjustment_api, monkeypatch):
    client, session_factory = adjustment_api
    later = MONDAY + timedelta(days=4, hours=14)
    with session_factory.begin() as db:
        db.get(Class, 2).grade = 12
        db.delete(db.get(SessionsTransfer, (2, 5)))
        db.add(SessionsTransfer(student_id=2, original_session_id=6, replacement_sessions_id=5))
        db.add(ClassEnrollment(student_id=2, class_id=2, starts_at=MONDAY - timedelta(days=1)))
        db.add(ClassSession(
            id=7, class_id=1, topic="Buổi 18", teaching_week=18,
            starts_at=later, ends_at=later + timedelta(hours=3),
        ))

    url = f"{ADJUSTMENT_URL}/5/move"
    assert client.put(url, headers=authorization(), json=move_body("2026-11-29")).status_code == 204
    assert client.put(url, headers=authorization(), json=move_body("2026-11-29")).status_code == 409
    with session_factory() as db:
        lesson_17 = db.get(ClassSession, 5)
        lesson_18 = db.get(ClassSession, 7)
        assert (lesson_17.teaching_week, lesson_17.topic, lesson_17.starts_at) == (17, "Buổi 5", later)
        assert lesson_18.starts_at == datetime(2026, 11, 29, 7, 30)
        transfer = db.get(SessionsTransfer, (2, 6))
        assert transfer.replacement_sessions_id == 5 and transfer.requires_confirmation

    monkeypatch.setattr(clock, "center_local_now", lambda: OTHER_START + timedelta(hours=3, minutes=1))
    pending_url = "/schedule/temporary-transfers/pending"
    pending = client.get(pending_url, headers=authorization(2))
    assert pending.status_code == 200 and len(pending.json()) == 1
    changed = pending.json()[0]
    assert (changed["teaching_week"], changed["session_id"], changed["starts_at"]) == (17, 5, later.isoformat())
    assert client.get("/schedule/upcoming", headers=authorization(2)).json()["starts_at"] == "2026-11-30T00:00:00"

    confirm_url = "/schedule/temporary-transfers/6/reconfirm"
    request = {
        "target_session_id": 5,
        "expected_target_starts_at": SOURCE_START.isoformat(),
        "expected_target_ends_at": (SOURCE_START + timedelta(hours=3)).isoformat(),
    }
    stale = client.put(confirm_url, headers=authorization(2), json=request)
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "SESSION_TIME_CHANGED"
    request.update(expected_target_starts_at=changed["starts_at"], expected_target_ends_at=changed["ends_at"])
    for _ in range(2):
        assert client.put(confirm_url, headers=authorization(2), json=request).status_code == 204
    assert client.get(pending_url, headers=authorization(2)).json() == []
    assert client.get("/schedule/upcoming", headers=authorization(2)).json()["topic"] == "Buổi 5"


def test_swap_keeps_chronology_in_both_affected_classes(adjustment_api):
    client, session_factory = adjustment_api
    class_1_middle = MONDAY + timedelta(days=2, hours=14)
    class_2_middle = MONDAY + timedelta(days=2, hours=7, minutes=30)
    with session_factory.begin() as db:
        for session_id, class_id, teaching_week, start in (
            (7, 1, 18, class_1_middle),
            (8, 2, 16, class_2_middle),
        ):
            db.add(ClassSession(
                id=session_id, class_id=class_id, teaching_week=teaching_week, topic=f"Buổi {teaching_week}",
                starts_at=start, ends_at=start + timedelta(hours=3),
            ))
    assert client.put(f"{ADJUSTMENT_URL}/5/swap", headers=authorization(), json=swap_body()).status_code == 204
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == class_1_middle
        assert db.get(ClassSession, 7).starts_at == OTHER_START
        assert db.get(ClassSession, 8).starts_at == SOURCE_START
        assert db.get(ClassSession, 6).starts_at == class_2_middle


def test_move_rolls_back_if_reordering_touches_attendance(adjustment_api):
    client, session_factory = adjustment_api
    later = MONDAY + timedelta(days=4, hours=14)
    with session_factory.begin() as db:
        db.add(ClassSession(
            id=7, class_id=1, topic="Đã điểm danh", teaching_week=18,
            starts_at=later, ends_at=later + timedelta(hours=3),
        ))
        db.add(SessionAttendance(student_id=2, session_id=7))
    assert client.put(f"{ADJUSTMENT_URL}/5/move", headers=authorization(), json=move_body("2026-11-29")).status_code == 409
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START
        assert db.get(ClassSession, 7).starts_at == later


def test_adjustment_routes_enforce_teacher_role_and_start_time(adjustment_api, monkeypatch):
    client, _ = adjustment_api
    move_url = f"{ADJUSTMENT_URL}/5/move"
    swap_url = f"{ADJUSTMENT_URL}/5/swap"
    assert client.put(move_url, headers=authorization(2), json=move_body()).status_code == 403
    assert client.put(swap_url, headers=authorization(2), json=swap_body()).status_code == 403
    monkeypatch.setattr(clock, "center_local_now", lambda: SOURCE_START)
    # Hoán đổi vẫn chỉ cho buổi chưa diễn ra; dời buổi đã tới giờ nhưng chưa dạy thì được (xem test riêng).
    assert client.put(swap_url, headers=authorization(), json=swap_body()).status_code == 409


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="requires migrated local MySQL")
@pytest.mark.parametrize("operation", ["move", "cancel"])
def test_mysql_concurrent_moves_and_double_cancel(operation, monkeypatch):
    unique = uuid4().hex
    future = datetime(2099, 7, 6, 14) + timedelta(days=int(unique[:4], 16) % 1_000)
    # Keep the isolated fixture dates within the two-year scheduling window.
    monkeypatch.setattr(clock, "center_local_now", lambda: future - timedelta(days=7))
    with Session(local_engine, expire_on_commit=False) as db, db.begin():
        teacher = User(
            full_name="Teacher concurrency fixture", phone_number=unique, hashed_password="unused",
            role=UserRole.TEACHER, must_change_password=False,
        )
        classroom = Class(name=f"Teacher concurrency {unique}", grade=12, starts_at=future)
        db.add_all([teacher, classroom])
        db.flush()
        sessions = [
            ClassSession(class_id=classroom.id, topic="Test move", starts_at=start, ends_at=start + timedelta(hours=3))
            for start in (future, future + timedelta(days=1))
        ]
        db.add_all(sessions)
        db.flush()
        teacher_id, class_id = teacher.id, classroom.id
        snapshots = [(session.id, session.starts_at) for session in sessions]

    try:
        assert local_engine.dialect.name == "mysql"
        ready = Barrier(2)
        target = (future + timedelta(days=2)).date().isoformat()
        with TestClient(app) as client, ThreadPoolExecutor(max_workers=2) as executor:
            def move(snapshot):
                session_id, starts_at = snapshot
                ready.wait(timeout=5)
                if operation == "cancel":
                    return client.put(f"{ADJUSTMENT_URL}/{session_id}/cancel", headers=authorization(teacher_id),
                                      json=cancel_body(starts_at)).status_code
                return client.put(f"{ADJUSTMENT_URL}/{session_id}/move", headers=authorization(teacher_id), json={
                    "expected_time": session_time(starts_at), "target_date": target, "target_shift": "morning",
                }).status_code

            if operation == "move":
                assert sorted(executor.map(move, snapshots)) == [204, 409]
                with Session(local_engine) as check:
                    starts = [check.get(ClassSession, sid).starts_at for sid, _ in snapshots]
                    assert sum(start.date().isoformat() == target for start in starts) == 1
                    assert sum(start == old for start, (_, old) in zip(starts, snapshots)) == 1
            else:
                assert list(executor.map(move, [snapshots[0]] * 2)) == [200, 200]
                with Session(local_engine) as check:
                    for sid, start in snapshots:
                        assert check.get(ClassSession, sid).starts_at == start + timedelta(days=7)
    finally:
        with Session(local_engine) as db, db.begin():
            db.execute(delete(ClassSession).where(ClassSession.class_id == class_id))
            db.execute(delete(Class).where(Class.id == class_id))
            db.execute(delete(User).where(User.id == teacher_id))


def topic_body(topic, previous="Nội dung buổi dạy"):
    return {"topic": topic, "previous_topic": previous}


def test_update_topic_saves_trimmed_text_and_is_safe_to_retry(teacher_api, sqlite_engine):
    url = "/teacher/sessions/1/topic"
    response = teacher_api.put(url, headers=authorization(), json=topic_body("  Hàm số mũ  "))
    assert response.status_code == 204
    # Gửi lại cùng nội dung (mạng chập chờn) vẫn thành công dù previous_topic đã cũ.
    assert teacher_api.put(url, headers=authorization(), json=topic_body("Hàm số mũ")).status_code == 204
    assert teacher_api.get("/teacher/sessions/1", headers=authorization()).json()["topic"] == "Hàm số mũ"


def test_update_topic_rejects_stale_cancelled_and_invalid_input(teacher_api, sqlite_engine):
    url = "/teacher/sessions/1/topic"
    assert teacher_api.put(url, headers=authorization(), json=topic_body("Bản tab 1")).status_code == 204

    stale = teacher_api.put(url, headers=authorization(), json=topic_body("Bản tab 2"))
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "SESSION_TOPIC_CHANGED"

    assert teacher_api.put("/teacher/sessions/3/topic", headers=authorization(), json=topic_body("X")).status_code == 404
    assert teacher_api.put("/teacher/sessions/999/topic", headers=authorization(), json=topic_body("X")).status_code == 404
    for body in (topic_body("   "), topic_body("x" * 256), {"topic": "X"}, {**topic_body("X"), "extra": 1}):
        assert teacher_api.put(url, headers=authorization(), json=body).status_code == 422
    assert teacher_api.put(url, headers=authorization(2), json=topic_body("X", "Bản tab 1")).status_code == 403

    with Session(sqlite_engine) as db:
        assert db.get(ClassSession, 1).topic == "Bản tab 1"


def cancel_body(start):
    return {"expected_time": session_time(start)}


def test_cancel_releases_transfers_into_session_and_is_safe_to_retry(adjustment_api):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/6/cancel"
    first = client.put(url, headers=authorization(), json=cancel_body(OTHER_START))
    assert first.status_code == 200 and first.json() == {"returned_students": 1}
    # Gửi lại (mạng chập chờn) không lỗi và không đếm lại.
    retry = client.put(url, headers=authorization(), json=cancel_body(OTHER_START))
    assert retry.status_code == 200 and retry.json() == {"returned_students": 0}
    assert client.get("/teacher/sessions/6", headers=authorization()).status_code == 200
    with session_factory() as db:
        session = db.get(ClassSession, 6)
        assert (session.status, session.teaching_week, session.starts_at) == ("scheduled", 17, OTHER_START + timedelta(days=7))
        assert db.get(SessionsTransfer, (2, 5)).superseded_at == MONDAY


def test_cancel_keeps_outgoing_transfer_of_shifted_class(adjustment_api):
    client, session_factory = adjustment_api
    response = client.put(f"{ADJUSTMENT_URL}/5/cancel", headers=authorization(), json=cancel_body(SOURCE_START))
    assert response.status_code == 200 and response.json() == {"returned_students": 0}
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START + timedelta(days=7)
        transfer = db.get(SessionsTransfer, (2, 5))
        assert transfer.replacement_sessions_id == 6 and transfer.superseded_at is None


def test_cancel_rejects_stale_started_attended_and_wrong_role(adjustment_api, monkeypatch):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/5/cancel"
    stale = client.put(url, headers=authorization(), json=cancel_body(OTHER_START))
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "SESSION_TIME_CHANGED"
    assert client.put(url, headers=authorization(2), json=cancel_body(SOURCE_START)).status_code == 403
    assert client.put(f"{ADJUSTMENT_URL}/999/cancel", headers=authorization(), json=cancel_body(SOURCE_START)).status_code == 404
    assert client.put(url, headers=authorization(), json={**cancel_body(SOURCE_START), "x": 1}).status_code == 422

    with session_factory.begin() as db:
        db.add(SessionAttendance(session_id=5, student_id=2))
    assert client.put(url, headers=authorization(), json=cancel_body(SOURCE_START)).status_code == 409

    monkeypatch.setattr(clock, "center_local_now", lambda: OTHER_START)
    with session_factory.begin() as db:
        db.add(SessionAttendance(session_id=6, student_id=2))
    started = client.put(f"{ADJUSTMENT_URL}/6/cancel", headers=authorization(), json=cancel_body(OTHER_START))
    assert started.status_code == 409 and "có mặt" in started.json()["detail"]
    with session_factory() as db:
        assert db.get(ClassSession, 5).status == db.get(ClassSession, 6).status == "scheduled"
        assert db.get(SessionsTransfer, (2, 5)).superseded_at is None


def test_move_into_other_class_slot_offers_swap(adjustment_api):
    client, session_factory = adjustment_api
    url = f"{ADJUSTMENT_URL}/5/move"
    taken = client.put(url, headers=authorization(), json=move_body("2026-11-25", "evening"))
    assert taken.status_code == 409
    detail = taken.json()["detail"]
    assert detail["code"] == "SLOT_TAKEN" and detail["other"]["session_id"] == 6
    assert detail["other"]["starts_at"] == OTHER_START.isoformat()
    # Cô đồng ý tráo: giao diện gọi hoán đổi với buổi đó.
    assert client.put(f"{ADJUSTMENT_URL}/5/swap", headers=authorization(), json=swap_body()).status_code == 204
    with session_factory.begin() as db:
        assert db.get(ClassSession, 5).starts_at == OTHER_START
        db.get(ClassSession, 6).class_id = 1
        db.get(ClassSession, 6).teaching_week = 18
    same_class = client.put(url, headers=authorization(), json={
        "expected_time": session_time(OTHER_START), "target_date": "2026-11-24", "target_shift": "afternoon"})
    assert same_class.status_code == 409 and not isinstance(same_class.json()["detail"], dict)


def close_untaught_source(session_factory):
    # Buổi 5 đã kết thúc 17:00 thứ Ba, không ai có mặt: hệ thống đã tự ghi vắng.
    with session_factory.begin() as db:
        db.get(ClassSession, 5).attendance_closed_at = SOURCE_START + timedelta(hours=3)
        db.add(SessionAbsence(session_id=5, student_id=2))
        db.add(ClassSession(id=7, class_id=1, topic="Buổi 18", teaching_week=18,
                            starts_at=MONDAY + timedelta(days=3, hours=14), ends_at=MONDAY + timedelta(days=3, hours=17)))


def test_ended_untaught_lesson_moves_to_future_in_lesson_order(adjustment_api, monkeypatch):
    client, session_factory = adjustment_api
    close_untaught_source(session_factory)
    with session_factory.begin() as db:
        # Đổi trợ giảng sau khi buổi 5 kết thúc: buổi đó được ghi lại cho người cũ.
        db.add(AssistantShift(session_id=5, assistant_id=7, kind="primary"))
    monkeypatch.setattr(clock, "center_local_now", lambda: SOURCE_START + timedelta(hours=4))
    moved = client.put(f"{ADJUSTMENT_URL}/5/move", headers=authorization(), json=move_body("2026-11-27", "afternoon"))
    assert moved.status_code == 204, moved.text
    with session_factory() as db:
        lesson_17, lesson_18 = db.get(ClassSession, 5), db.get(ClassSession, 7)
        # Bài 17 học trước: nhận ca thứ Năm của bài 18, bài 18 sang ca thứ Sáu vừa chọn.
        assert lesson_17.starts_at == MONDAY + timedelta(days=3, hours=14)
        assert lesson_18.starts_at == datetime(2026, 11, 27, 14)
        assert lesson_17.attendance_closed_at is None
        assert db.get(SessionAbsence, (5, 2)) is None
        assert db.get(AssistantShift, 5) is None  # về trợ giảng đang phụ trách lớp


def test_ended_untaught_lesson_can_be_cancelled_within_a_week(adjustment_api, monkeypatch):
    client, session_factory = adjustment_api
    close_untaught_source(session_factory)
    with session_factory.begin() as db:
        add_score_form(db, mark=False)  # Phiếu mới có đầu điểm đi theo bài sang tuần sau.
    monkeypatch.setattr(clock, "center_local_now", lambda: SOURCE_START + timedelta(days=7))
    late = client.put(f"{ADJUSTMENT_URL}/5/cancel", headers=authorization(), json=cancel_body(SOURCE_START))
    assert late.status_code == 409 and "1 tuần" in late.json()["detail"]
    monkeypatch.setattr(clock, "center_local_now", lambda: SOURCE_START + timedelta(hours=4))
    assert client.put(f"{ADJUSTMENT_URL}/5/cancel", headers=authorization(), json=cancel_body(SOURCE_START)).status_code == 200
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START + timedelta(days=7)
        assert db.get(ClassSession, 7).starts_at == MONDAY + timedelta(days=10, hours=14)
        assert db.get(ClassSession, 5).attendance_closed_at is None
        assert db.get(SessionAbsence, (5, 2)) is None


def add_score_form(db, mark):
    db.add(ScoreForm(session_id=5, teacher_id=1))
    db.flush()
    item = ScoreItem(session_id=5, title="Kiểm tra 15 phút")
    db.add(item)
    db.flush()
    if mark:
        db.add(ScoreMark(item_id=item.id, student_id=2, score=8))


@pytest.mark.parametrize("record", ["presence", "note", "score"])
def test_taught_or_ended_class_lesson_stays_in_history(adjustment_api, monkeypatch, record):
    client, session_factory = adjustment_api
    close_untaught_source(session_factory)
    with session_factory.begin() as db:
        db.delete(db.get(SessionAbsence, (5, 2)))
        if record == "score":
            add_score_form(db, mark=True)
        else:
            db.add(SessionAttendance(session_id=5, student_id=2) if record == "presence"
                   else SessionAttendanceNote(session_id=5, student_id=2, note="Làm bài tốt"))
    monkeypatch.setattr(clock, "center_local_now", lambda: SOURCE_START + timedelta(hours=4))
    for action, body in (("move", move_body("2026-11-27", "afternoon")), ("cancel", cancel_body(SOURCE_START))):
        response = client.put(f"{ADJUSTMENT_URL}/5/{action}", headers=authorization(), json=body)
        assert response.status_code == 409 and "có mặt" in response.json()["detail"]
    with session_factory.begin() as db:
        db.query(SessionAttendance).delete()
        db.query(SessionAttendanceNote).delete()
        db.query(ScoreMark).delete()
        db.get(Class, 1).ends_at = SOURCE_START + timedelta(hours=3)
    ended = client.put(f"{ADJUSTMENT_URL}/5/move", headers=authorization(), json=move_body("2026-11-27", "afternoon"))
    assert ended.status_code == 409 and "kết thúc" in ended.json()["detail"]
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == SOURCE_START


def makeup_body(target_date, target_shift="afternoon"):
    return {"target_date": target_date, "target_shift": target_shift}


def legacy_cancelled_source(session_factory):
    # Historical cancellations still need manual makeup. New cancellations move the existing lesson.
    with session_factory.begin() as db:
        db.get(ClassSession, 5).status = "cancelled"


def test_cancel_teacher_and_student_see_same_lesson_next_week(adjustment_api):
    client, factory = adjustment_api
    with factory.begin() as db:
        db.delete(db.get(SessionsTransfer, (2, 5)))
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=MONDAY - timedelta(days=1)))

    def weekly(teacher, day):
        prefix = "/teacher" if teacher else ""
        response = client.get(f"{prefix}/schedule/weekly?week_start={day}",
                              headers=authorization(1 if teacher else 2))
        assert response.status_code == 200
        data = response.json()
        sessions = {item["id"]: item for item in data["sessions"]}
        if not teacher:
            assert (5 in sessions) == (5 in data["my_session_ids"])
        return sessions

    assert 5 in weekly(False, "2026-11-23")
    assert client.put(f"{ADJUSTMENT_URL}/5/cancel", headers=authorization(), json=cancel_body(SOURCE_START)).status_code == 200
    for teacher in (True, False):
        assert 5 not in weekly(teacher, "2026-11-23")
        moved = weekly(teacher, "2026-11-30")[5]
        assert moved["starts_at"].startswith("2026-12-01T14:00")
        assert (moved["teaching_week"], moved["topic"]) == (17, "Buổi 5")


def test_cancel_rolls_all_following_slots_forward_once(adjustment_api):
    client, factory = adjustment_api
    starts = {7: SOURCE_START + timedelta(days=2), 8: SOURCE_START + timedelta(days=7),
              9: datetime(2026, 12, 29, 14)}
    with factory.begin() as db:
        db.get(Class, 1).ends_at = datetime(2026, 12, 31)
        for sid, start in starts.items():
            db.add(ClassSession(id=sid, class_id=1, topic=f"Bài {sid}", teaching_week=sid + 11,
                                starts_at=start, ends_at=start + timedelta(minutes=90)))
        db.add(SessionsTransfer(student_id=2, original_session_id=4, replacement_sessions_id=7))
    url = f"{ADJUSTMENT_URL}/5/cancel"
    for _ in range(2):
        assert client.put(url, headers=authorization(), json=cancel_body(SOURCE_START)).status_code == 200
    assert client.get(f"{ADJUSTMENT_URL}/cancelled?class_id=1", headers=authorization()).json() == []
    with factory() as db:
        assert db.get(ClassSession, 1).starts_at == MONDAY
        assert db.get(ClassSession, 3).status == "cancelled"
        assert db.get(ClassSession, 6).starts_at == OTHER_START
        assert db.get(ClassSession, 5).starts_at == SOURCE_START + timedelta(days=7)
        for sid, start in starts.items():
            item = db.get(ClassSession, sid)
            assert (item.starts_at, item.ends_at) == (start + timedelta(days=7), start + timedelta(days=7, minutes=90))
            assert (item.teaching_week, item.topic) == (sid + 11, f"Bài {sid}")
        assert db.get(Class, 1).ends_at == datetime(2027, 1, 5, 23, 59, 59)
        assert db.get(SessionsTransfer, (2, 4)).requires_confirmation


@pytest.mark.parametrize("blocker", ["conflict", "attendance", "closed"])
def test_cancel_later_blocker_keeps_entire_schedule_and_transfer(adjustment_api, blocker):
    client, factory = adjustment_api
    later = OTHER_START + timedelta(days=7)
    with factory.begin() as db:
        db.add(ClassSession(id=7, class_id=2, topic="Bài 18", teaching_week=18, starts_at=later,
                            ends_at=later + timedelta(hours=3), attendance_closed_at=MONDAY if blocker == "closed" else None))
        if blocker == "conflict":
            db.add(ClassSession(id=8, class_id=1, topic="Trùng ca", starts_at=later + timedelta(days=7, hours=1),
                                ends_at=later + timedelta(days=7, hours=2)))
        if blocker == "attendance":
            db.add(SessionAttendance(session_id=7, student_id=2))
    result = client.put(f"{ADJUSTMENT_URL}/6/cancel", headers=authorization(), json=cancel_body(OTHER_START))
    assert result.status_code == 409
    with factory() as db:
        assert db.get(ClassSession, 6).starts_at == OTHER_START
        assert db.get(ClassSession, 7).starts_at == later
        assert db.get(SessionsTransfer, (2, 5)).superseded_at is None


def test_makeup_copies_lesson_lists_pending_weeks_and_is_safe_to_retry(adjustment_api):
    client, session_factory = adjustment_api
    legacy_cancelled_source(session_factory)
    pending = client.get(f"{ADJUSTMENT_URL}/cancelled?class_id=1", headers=authorization())
    assert pending.status_code == 200
    assert [(item["id"], item["teaching_week"], item["topic"]) for item in pending.json()] == [(5, 17, "Buổi 5")]

    url = f"{ADJUSTMENT_URL}/5/makeup"
    first = client.post(url, headers=authorization(), json=makeup_body("2026-11-27"))
    assert first.status_code == 200 and first.json()["starts_at"] == "2026-11-27T14:00:00"
    retry = client.post(url, headers=authorization(), json=makeup_body("2026-11-27"))
    assert retry.status_code == 200 and retry.json() == first.json()
    assert client.get(f"{ADJUSTMENT_URL}/cancelled?class_id=1", headers=authorization()).json() == []
    other_slot = client.post(url, headers=authorization(), json=makeup_body("2026-11-28"))
    assert other_slot.status_code == 409

    with session_factory() as db:
        makeup = db.get(ClassSession, first.json()["session_id"])
        assert (makeup.class_id, makeup.teaching_week, makeup.topic, makeup.status) == (1, 17, "Buổi 5", "scheduled")
        assert db.get(ClassSession, 5).status == "cancelled"


def test_makeup_after_next_lesson_keeps_lesson_order(adjustment_api):
    client, session_factory = adjustment_api
    thursday = datetime(2026, 11, 26, 14)
    with session_factory.begin() as db:
        db.add(ClassSession(id=7, class_id=1, topic="Buổi 18", teaching_week=18,
                            starts_at=thursday, ends_at=thursday + timedelta(hours=3)))
    legacy_cancelled_source(session_factory)
    url = f"{ADJUSTMENT_URL}/5/makeup"
    request = makeup_body("2026-11-28", "morning")
    response = client.post(url, headers=authorization(), json=request)
    # Bài tuần 17 học trước bài tuần 18: buổi bù nhận khung thứ Năm, bài 18 lùi sang khung cô chọn.
    assert response.status_code == 200 and response.json()["starts_at"] == thursday.isoformat()
    retry = client.post(url, headers=authorization(), json=request)
    assert retry.status_code == 200 and retry.json() == response.json()
    assert client.post(url, headers=authorization(), json=makeup_body("2026-11-26")).status_code == 409
    with session_factory() as db:
        assert db.get(ClassSession, 7).starts_at == datetime(2026, 11, 28, 7, 30)


def test_makeup_after_taught_lesson_does_not_block_later_moves(adjustment_api, monkeypatch):
    client, session_factory = adjustment_api
    wednesday = datetime(2026, 11, 25, 14)
    with session_factory.begin() as db:
        db.add(ClassSession(id=7, class_id=1, topic="Buổi 18", teaching_week=18,
                            starts_at=wednesday, ends_at=wednesday + timedelta(hours=3)))
    legacy_cancelled_source(session_factory)
    monkeypatch.setattr(clock, "center_local_now", lambda: wednesday + timedelta(hours=4))
    response = client.post(f"{ADJUSTMENT_URL}/5/makeup", headers=authorization(), json=makeup_body("2026-11-27"))
    assert response.status_code == 200 and response.json()["starts_at"] == "2026-11-27T14:00:00"
    makeup_id = response.json()["session_id"]
    moved = client.put(f"{ADJUSTMENT_URL}/{makeup_id}/move", headers=authorization(), json={
        "expected_time": session_time(datetime(2026, 11, 27, 14)), "target_date": "2026-11-29", "target_shift": "morning",
    })
    assert moved.status_code == 204
    with session_factory() as db:
        assert db.get(ClassSession, 7).starts_at == wednesday


def test_makeup_rejects_unavailable_slots_and_sessions(adjustment_api):
    client, session_factory = adjustment_api
    assert client.post(f"{ADJUSTMENT_URL}/6/makeup", headers=authorization(), json=makeup_body("2026-11-27")).status_code == 409
    assert client.post(f"{ADJUSTMENT_URL}/999/makeup", headers=authorization(), json=makeup_body("2026-11-27")).status_code == 404
    legacy_cancelled_source(session_factory)
    url = f"{ADJUSTMENT_URL}/5/makeup"
    # Trùng giờ buổi 6 (thứ Tư 18:00), ca đã qua, sai ca và sai vai trò.
    assert client.post(url, headers=authorization(), json=makeup_body("2026-11-25", "evening")).status_code == 409
    assert client.post(url, headers=authorization(), json=makeup_body("2026-11-22")).status_code == 409
    assert client.post(url, headers=authorization(), json=makeup_body("2026-11-27", "night")).status_code == 422
    assert client.post(url, headers=authorization(2), json=makeup_body("2026-11-27")).status_code == 403
    with session_factory() as db:
        assert db.query(ClassSession).filter_by(class_id=1, teaching_week=17, status="scheduled").count() == 0


def test_makeup_carries_outgoing_transfer_so_student_has_one_session(adjustment_api, monkeypatch):
    client, session_factory = adjustment_api
    with session_factory.begin() as db:
        db.get(Class, 2).grade = 12
        db.add(ClassEnrollment(student_id=2, class_id=1, starts_at=MONDAY - timedelta(days=1)))
    # Em lớp 1 đã đổi buổi 5 sang buổi 6 lớp 2; cô cho nghỉ buổi 5 rồi xếp bù.
    legacy_cancelled_source(session_factory)
    makeup = client.post(f"{ADJUSTMENT_URL}/5/makeup", headers=authorization(), json=makeup_body("2026-11-27")).json()["session_id"]
    with session_factory() as db:
        assert db.get(SessionsTransfer, (2, 5)) is None
        assert db.get(SessionsTransfer, (2, makeup)).replacement_sessions_id == 6

    monkeypatch.setattr(clock, "center_local_now", lambda: datetime(2026, 11, 28))
    rosters = {
        session_id: {row["student_id"]: row["assignment"] for row in
                     client.get(f"/teacher/sessions/{session_id}/attendance", headers=authorization()).json()["students"]}
        for session_id in (makeup, 6)
    }
    # Em chỉ phải học ở buổi 6; sổ buổi bù ghi em đã đổi sang lớp khác.
    assert rosters[makeup][2] == "transferred_out" and rosters[6][2] == "transferred_in"


def test_makeup_retry_only_matches_the_makeup_slot(adjustment_api):
    client, session_factory = adjustment_api
    later = datetime(2026, 11, 26, 14)
    with session_factory.begin() as db:
        db.add(ClassSession(id=7, class_id=1, topic="Buổi 18", teaching_week=18,
                            starts_at=later, ends_at=later + timedelta(hours=3)))
    legacy_cancelled_source(session_factory)
    url = f"{ADJUSTMENT_URL}/5/makeup"
    first = client.post(url, headers=authorization(), json=makeup_body("2026-11-25", "morning"))
    assert first.status_code == 200
    assert client.post(url, headers=authorization(), json=makeup_body("2026-11-25", "morning")).json() == first.json()
    # Giờ của buổi 18 trong cùng lớp không phải yêu cầu cũ.
    assert client.post(url, headers=authorization(), json=makeup_body("2026-11-26")).status_code == 409


def test_assistant_adjusts_only_own_class_but_swaps_with_any(adjustment_api):
    client, session_factory = adjustment_api
    with session_factory.begin() as db:
        db.add_all([User(id=uid, role=UserRole.TEACHING_ASSISTANT, full_name=f"TG {uid}", phone_number=str(uid),
                         hashed_password="unused", is_active=True, must_change_password=False) for uid in (7, 8)])
        db.flush()
        db.get(Class, 1).assistant_id = 7  # 7 phụ trách 12A (buổi 5); 8 không phụ trách lớp nào.
    stranger, owner = authorization(8), authorization(7)
    assert client.put(f"{ADJUSTMENT_URL}/5/move", json=move_body(), headers=stranger).status_code == 404
    assert client.put(f"{ADJUSTMENT_URL}/6/move", json={**move_body(), "expected_time": session_time(OTHER_START)},
                      headers=owner).status_code == 404  # Buổi 6 thuộc 11A, không phải lớp của 7.
    assert client.get(f"{ADJUSTMENT_URL}/cancelled?class_id=2", headers=owner).status_code == 404
    assert client.get(f"{ADJUSTMENT_URL}/cancelled?class_id=1", headers=owner).status_code == 200
    # Tráo buổi lớp mình với buổi lớp khác được (người dùng chốt 24/12).
    assert client.put(f"{ADJUSTMENT_URL}/5/swap", json=swap_body(), headers=owner).status_code == 204
    with session_factory() as db:
        assert db.get(ClassSession, 5).starts_at == OTHER_START
        assert db.get(ClassSession, 6).starts_at == SOURCE_START
