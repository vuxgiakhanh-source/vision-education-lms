"""Phát hành kỳ thi: kiểm đủ điều kiện, khóa đề, chốt danh sách người thi trong một giao dịch."""

import os
import threading
import uuid
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.clock import center_local_now
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import create_access_token
from app.database.database import get_session_factory
from app.main import app
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_grading import ExamGradingKey, ExamGradingRevision
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.schedule import ClassSession
from app.models.student import Student
from app.models.user import User

KEY = {"1.1": {"type": "multiple_choice", "correct": "B"}}
STRUCTURE = {"sections": [{"title": "", "questions": [{"id": "1.1", "number": 1, "type": "multiple_choice", "options": ["A", "B", "C", "D"]}]}]}


def authorization(user_id: int = 1) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token({'id': user_id}, timedelta(minutes=5))}"}


def seed(db, *, key=KEY):
    """Giáo viên 1 và 2; học sinh 10–14 (14 bị khóa); lớp 100 có 10, 11 (11 rời lớp), 12 vào sau; đề 50 của giáo viên 1."""
    now = center_local_now()
    for uid, role, active in ((1, UserRole.TEACHER, True), (2, UserRole.TEACHER, True), (10, UserRole.STUDENT, True),
                              (11, UserRole.STUDENT, True), (12, UserRole.STUDENT, True), (13, UserRole.STUDENT, True),
                              (14, UserRole.STUDENT, False)):
        db.add(User(id=uid, full_name=f"U{uid}", phone_number=f"p{uid}", hashed_password="x", role=role,
                    is_active=active, must_change_password=False))
    db.flush()
    for uid in (10, 11, 12, 13, 14):
        db.add(Student(user_id=uid, grade=12))
    db.add(Class(id=100, name="12A", grade=12, starts_at=now - timedelta(days=60)))
    db.flush()
    db.add(ClassEnrollment(student_id=10, class_id=100, starts_at=now - timedelta(days=30)))
    db.add(ClassEnrollment(student_id=11, class_id=100, starts_at=now - timedelta(days=30), ends_at=now - timedelta(days=1)))
    db.add(ClassEnrollment(student_id=12, class_id=100, starts_at=now + timedelta(days=3)))
    db.add(ExamPaper(id=50, created_by=1, title="Đề", kind="structured", structure=STRUCTURE, structure_hash="0" * 64,
                     created_at=now, visibility="private"))
    db.flush()
    if key is not None:
        db.add(ExamAnswerKey(paper_id=50, key=key, scoring={}, version=1))


@pytest.fixture
def publish_api(monkeypatch, sqlite_engine):
    session_factory = sessionmaker(bind=sqlite_engine)
    with session_factory.begin() as db:
        seed(db)
    monkeypatch.setitem(app.dependency_overrides, get_session_factory, lambda: session_factory)
    with TestClient(app) as client:
        yield client, session_factory


def ready_draft(client, **overrides):
    opens = (center_local_now() + timedelta(days=1)).replace(microsecond=0)
    body = {"title": "Thi thử", "paper_id": 50, "opens_at": opens.isoformat(),
            "closes_at": (opens + timedelta(minutes=120)).isoformat(), "duration_minutes": 90,
            "audience": {"class_ids": [100], "student_ids": [13]}}
    body.update(overrides)
    exam_id = client.post("/teacher/exams", headers=authorization(), json=body).json()["exam_id"]
    return exam_id, client.get(f"/teacher/exams/{exam_id}", headers=authorization()).json()["version"]


@pytest.fixture
def assistant_api(publish_api):
    client, factory = publish_api
    with factory.begin() as db:
        db.get(User, 1).role = UserRole.TEACHING_ASSISTANT
        db.get(Class, 100).assistant_id = 1
        db.add(Class(id=101, name="12B", grade=12, starts_at=center_local_now() - timedelta(days=4)))
        db.flush()
        db.add(ClassEnrollment(student_id=13, class_id=101, starts_at=center_local_now() - timedelta(days=2)))
    client.headers.update(authorization())
    return client, factory


def test_assistant_rechecks_current_scope_on_save_and_publish(assistant_api):
    client, factory = assistant_api
    url = "/teacher/exams"
    options = client.get(url + "/audience-options").json()
    assert [c["id"] for c in options["classes"]] == [100]
    assert [s["id"] for s in options["students"]] == [10]
    for body in ({"audience": {"class_ids": [101]}}, {"audience": {"student_ids": [13]}, "kind": "practice"},
                 {"kind": "homework", "homework_mode": "fixed", "homework_week": 2, "audience": {"class_ids": [100]}}):
        assert client.post(url, json=body).status_code == 422
    eid, version = ready_draft(client, audience={"class_ids": [100]})
    path = f"{url}/{eid}"
    assert client.put(path, json={"version": version, "audience": {"class_ids": [100, 101]}}).status_code == 422
    with factory.begin() as db:
        db.get(Class, 100).assistant_id = None
    assert client.post(path + "/publish", json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 422
    with factory() as db:
        assert db.get(Exam, eid).status == "draft"
        assert db.scalar(select(ExamParticipant.student_id)) is None


def test_assistant_multiple_classes_then_partial_and_full_revocation(assistant_api):
    client, factory = assistant_api
    with factory.begin() as db:
        db.get(Class, 101).assistant_id = 1
    eid, version = ready_draft(client, audience={"class_ids": [100, 101]})
    path = f"/teacher/exams/{eid}"
    assert client.post(path + "/publish", json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200
    assert len(client.get(path + "/monitor").json()["students"]) == 2
    with factory.begin() as db:
        db.get(Class, 101).assistant_id = None
    view = client.get(path + "/monitor").json()
    assert view["exam"]["read_only"]
    assert [s["student_id"] for s in view["students"]] == [10]
    assert client.get(path + "/results/export").status_code == 404
    with factory.begin() as db:
        db.get(Class, 100).assistant_id = None
    for resource in ("/monitor", "/results", "/results.csv", "/addable-students?q=U13"):
        assert client.get(path + resource).status_code == 404


def test_assistant_cannot_add_other_student_to_open_room(assistant_api):
    client, _ = assistant_api
    now = center_local_now().replace(microsecond=0)
    eid, version = ready_draft(client, audience={"student_ids": [10]}, opens_at=(now - timedelta(minutes=5)).isoformat(),
                               closes_at=(now + timedelta(minutes=115)).isoformat())
    path = f"/teacher/exams/{eid}"
    assert client.post(path + "/publish", json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200
    assert client.get(path + "/addable-students?q=U13").json() == []
    assert client.post(path + "/students", json={"student_id": 13}).status_code == 409


def test_new_bank_paper_requires_labels_and_reuse_preserves_them(publish_api):
    client, factory = publish_api
    eid, version = ready_draft(client)
    path = f"/teacher/exams/{eid}/publish"
    for partial in ({}, {"bank_grade": 11}, {"bank_category": "Tổng ôn"},
                    {"bank_grade": 11, "bank_category": "Không có loại này"}):
        assert client.post(path, headers=authorization(), json=dict(version=version, **partial)).status_code == 422
    with factory() as db:
        assert db.get(Exam, eid).status == "draft"
        assert db.get(ExamPaper, 50).visibility == "private"
        assert db.get(ExamPaper, 50).bank_labels is None
    labels = dict(bank_grade=11, bank_category="Tổng ôn")
    assert client.post(path, headers=authorization(), json=dict(version=version, **labels)).is_success
    assert client.post(path, headers=authorization(), json=dict(version=version)).is_success
    second, version = ready_draft(client)
    assert client.post(f"/teacher/exams/{second}/publish", headers=authorization(),
                       json=dict(version=version, bank_grade=10, bank_category="Khác")).is_success
    with factory() as db:
        assert db.get(ExamPaper, 50).bank_labels == {"grade": 11, "category": "Tổng ôn"}
    # Lát 2.3: đổi tên và ẩn đề trong Kho không làm hỏng kỳ thi đã giao.
    with factory() as db:
        titles = {exam_id: db.get(Exam, exam_id).title for exam_id in (eid, second)}
    bank = "/teacher/exam-bank/papers/50"
    current = client.get("/teacher/exam-bank/papers", headers=authorization()).json()
    previous = next(row["title"] for row in current if row["paper_id"] == 50)
    assert client.put(bank + "/title", headers=authorization(), json={"previous": previous, "title": "Đề mới"}).status_code == 200
    assert client.put(bank + "/visibility", headers=authorization(), json={"hidden": True}).status_code == 204
    for exam_id in (eid, second):
        assert client.get(f"/teacher/exams/{exam_id}/monitor", headers=authorization()).status_code == 200
    with factory() as db:
        assert {exam_id: db.get(Exam, exam_id).title for exam_id in (eid, second)} == titles
        assert db.get(ExamPaper, 50).bank_labels == {"grade": 11, "category": "Tổng ôn"}


def test_publish_freezes_participants_locks_the_paper_and_is_repeatable(publish_api):
    client, session_factory = publish_api
    exam_id, version = ready_draft(client)
    response = client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert response.status_code == 200
    assert response.json() == {"exam_id": exam_id, "participants": 2, "skipped_student_ids": []}
    with session_factory() as db:
        rows = db.execute(select(ExamParticipant.student_id, ExamParticipant.added_via, ExamParticipant.class_id)
                          .where(ExamParticipant.exam_id == exam_id).order_by(ExamParticipant.student_id)).all()
        # 10 đang trong lớp; 11 đã rời lớp; 12 chưa vào lớp; 13 được chọn riêng.
        assert [tuple(r) for r in rows] == [(10, "class", 100), (13, "student", None)]
        assert db.get(ExamPaper, 50).status == "locked"
        assert db.get(Exam, exam_id).status == "published"
    again = client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert again.status_code == 200 and again.json()["participants"] == 2
    monitor = client.get(f"/teacher/exams/{exam_id}/monitor", headers=authorization())
    assert monitor.status_code == 200
    details = monitor.json()
    assert [(s["student_id"], s["class_id"]) for s in details["students"]] == [(10, 100), (13, None)]
    assert details["exam"]["class_names"] == ["12A"]
    assert details["exam"]["paper_id"] == 50
    assert details["exam"]["state"] == "upcoming"
    assert [(row["student_id"], row["class_name"]) for row in details["students"]] == [(10, "12A"), (13, None)]
    assert client.get("/teacher/exams/drafts", headers=authorization()).json() == []  # không còn là nháp


def test_duplicate_practice_rejects_overlap_but_allows_other_students(publish_api):
    client, factory = publish_api
    def assign(ids, duration):
        eid, version = ready_draft(client, kind="practice", practice_grade=12, practice_tags=["Đại số"],
                                   duration_minutes=duration, opens_at=None, closes_at=None,
                                   audience={"student_ids": ids})
        return client.post(f"/teacher/exams/{eid}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert assign([10], 30).status_code == 200
    duplicate = assign([10, 13], 60)
    assert duplicate.status_code == 422 and "HS10" in duplicate.text
    assert assign([13], 45).status_code == 200
    for uid, minutes in [(10, 30), (13, 45)]:
        [paper] = client.get("/student/practice/papers", headers=authorization(uid)).json()["papers"]
        assert paper["duration_minutes"] == minutes


def test_published_practice_is_private_repeatable_and_untimed(publish_api):
    client, factory = publish_api
    eid, version = ready_draft(client, kind="practice", practice_grade=11, practice_tags=[" Hình học ", "hình học", "Ôn cuối kì 1"], opens_at=None, closes_at=None, save_to_bank=False)
    path = f"/teacher/exams/{eid}/publish"
    for _ in range(2):
        result = client.post(path, headers=authorization(), json={"version": version})
        assert result.status_code == 200, result.text
    for uid in (10, 13):
        assert client.get("/student/exams", headers=authorization(uid)).json() == []
        [paper] = client.get("/student/practice/papers", headers=authorization(uid)).json()["papers"]
        assert paper["grade"] == 11 and paper["chapters"] == ["Hình học", "Ôn cuối kì 1"]
        assert (paper["title"], paper["duration_minutes"]) == ("Thi thử", 90)
    assert client.get("/student/practice/papers", headers=authorization(11)).json()["papers"] == []
    path = "/student/practice/papers/50/attempts"
    assert client.post(path, headers=authorization(11)).status_code == 404
    for _ in range(2):
        attempt = client.post(path, headers=authorization(10)).json()
        assert attempt["duration_minutes"] == 90
        submitted = client.post(f"/student/practice/attempts/{attempt['attempt_id']}/submit", headers=authorization(10),
                                json={"version": 0, "answers": {"1.1": "B"}})
        assert submitted.json()["result"]["correct_count"] == 1
    history = client.get("/student/practice/history", headers=authorization(10)).json()
    assert len(history) == 2 and all(row["available"] for row in history)
    with factory.begin() as db:
        assert db.get(ExamPaper, 50).visibility == "private"
        db.get(Exam, eid).status = "cancelled"
    assert client.post(path, headers=authorization(10)).status_code == 404


@pytest.mark.parametrize("delta", [None, -1, 120])
def test_fixed_homework_requires_future_deadline_without_lesson(publish_api, delta):
    client, factory = publish_api
    now = center_local_now().replace(microsecond=0)
    due = now + timedelta(minutes=delta) if delta else None
    eid, version = ready_draft(client, kind="homework", homework_mode="fixed", homework_week=8,
                               opens_at=None, closes_at=due.isoformat() if due else None,
                               audience={"class_ids": [100]})
    result = client.post(f"/teacher/exams/{eid}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    if not due or due <= now:
        assert result.status_code == 422 and "hạn nộp chung" in result.text
        return
    assert result.status_code == 200, result.text
    with factory.begin() as db:
        row = db.scalar(select(ExamParticipant).where(ExamParticipant.exam_id == eid))
        assert row.homework_session_id is None and row.homework_due_at is None
        assert db.get(Exam, eid).closes_at == due
    [item] = client.get("/student/exams", headers=authorization(10)).json()
    [published] = client.get("/teacher/exams/published", headers=authorization()).json()
    monitor = client.get(f"/teacher/exams/{eid}/monitor", headers=authorization()).json()["exam"]
    for info in (published, monitor):
        assert info["homework_mode"] == "fixed" and info["homework_week"] == 8
    assert item["homework_week"] == 8 and item["homework_grade"] == 12
    assert item["homework_due_at"][:19] == due.isoformat()


def test_homework_can_be_published_without_a_lesson_number(publish_api):
    client, factory = publish_api
    due = center_local_now().replace(microsecond=0) + timedelta(hours=30)
    eid, version = ready_draft(client, kind="homework", homework_mode="fixed", homework_week=None,
                               opens_at=None, closes_at=due.isoformat(), audience={"class_ids": [100]})
    result = client.post(f"/teacher/exams/{eid}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert result.status_code == 200, result.text
    [item] = client.get("/student/exams", headers=authorization(10)).json()
    assert item["kind"] == "homework" and "homework_week" not in item and "homework_grade" not in item
    [notice] = client.get("/notifications", headers=authorization(10)).json()["items"]
    assert notice["title"] == "Bài tập mới"


def test_grade_homework_moves_only_the_transferred_student(publish_api):
    client, factory = publish_api
    now = center_local_now().replace(microsecond=0)
    early, late = now + timedelta(hours=8), now + timedelta(days=2)
    eid, version = ready_draft(client, kind="homework", homework_week=8, opens_at=None, closes_at=None, audience={"class_ids": [100]})
    path = f"/teacher/exams/{eid}/publish"
    missing = client.post(path, headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert missing.status_code == 422 and "HS10" in missing.text
    with factory.begin() as db:
        db.add(Class(id=101, name="12B", grade=12, starts_at=now - timedelta(days=60)))
        db.flush()
        db.add(ClassEnrollment(student_id=13, class_id=101, starts_at=now - timedelta(days=3)))
        for sid, cid, start in [(1, 100, early), (2, 101, late)]:
            db.add(ClassSession(id=sid, class_id=cid, teaching_week=1, topic="Ôn tập", starts_at=start,
                                ends_at=start + timedelta(hours=2)))
    response = client.post(path, headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert response.status_code == 200, response.text
    assert response.json()["participants"] == 2
    def due(uid):
        [row] = client.get("/student/exams", headers=authorization(uid)).json()
        assert row["homework_due_at"] == row["closes_at"]
        return row["homework_due_at"][:19]
    assert due(10) == early.isoformat() and due(13) == late.isoformat()
    monitor = client.get(f"/teacher/exams/{eid}/monitor", headers=authorization()).json()
    assert monitor["exam"]["kind"] == "homework"
    assert {r["student_id"]: r["homework_due_at"][:19] for r in monitor["students"]} == {
        10: early.isoformat(), 13: late.isoformat(),
    }
    for current, target, start in [(1, 2, late), (2, 1, early)]:
        response = client.put("/schedule/temporary-transfers/1", headers=authorization(10), json={
            "expected_enrollment_id": 1, "expected_current_session_id": current, "target_session_id": target,
            "expected_target_starts_at": start.isoformat(),
            "expected_target_ends_at": (start + timedelta(hours=2)).isoformat(),
        })
        assert response.is_success, response.text
        assert due(10) == start.isoformat() and due(13) == late.isoformat()
    with factory() as db:
        from app.modules.exams.attempts.repository import AttemptRepository
        repo = AttemptRepository(db)
        assert repo.lock_start_window(eid, 10).closes_at == early
        assert repo.lock_start_window(eid, 13).closes_at == late
        assert repo.lock_start_window(eid) is None
    from app.modules.exams.homework import refresh_lesson_deadlines
    with factory.begin() as db:
        db.get(ClassSession, 1).starts_at = early + timedelta(minutes=30)
        refresh_lesson_deadlines(db, [1], now)
    assert due(10) == (early + timedelta(minutes=30)).isoformat()
    assert due(13) == late.isoformat()


@pytest.mark.parametrize("via", ["student", "teacher", "group", "end", "reassign", "no_schedule", "earlier", "submitted", "expired"])
def test_homework_follows_new_enrollment(publish_api, via):
    from app.modules.exams.homework import (
        attach_new_lessons,
        refresh_lesson_deadlines,
    )
    from app.modules.schedule.student.permanent_transfers.router import _move_group
    from app.modules.schedule.student.permanent_transfers.schemas import (
        ConfirmPermanentTransferRequest,
    )

    client, factory = publish_api
    now = center_local_now().replace(microsecond=0)
    old, new = now + timedelta(minutes=30), now + timedelta(hours=3)
    with factory.begin() as db:
        db.add(Class(id=101, name="12B", grade=12, starts_at=now - timedelta(days=30)))
        db.flush()
        db.add(ClassEnrollment(student_id=13, class_id=100, starts_at=now - timedelta(days=2)))
        for sid, cid, start in [(1, 100, old), (2, 101, new)]:
            if sid == 2 and via in ("no_schedule", "earlier"):
                continue
            db.add(ClassSession(id=sid, class_id=cid, teaching_week=1, topic="Ôn tập",
                                starts_at=start, ends_at=start + timedelta(hours=1)))
    def publish(mode):
        eid, version = ready_draft(client, kind="homework", homework_week=3, homework_mode=mode,
                                   opens_at=None, closes_at=new.isoformat() if mode == "fixed" else None,
                                   audience={"class_ids": [100]})
        result = client.post(f"/teacher/exams/{eid}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
        assert result.status_code == 200, result.text
        return eid
    eid = publish("next_lesson")
    fixed = publish("fixed")
    with factory.begin() as db:
        if via == "expired":
            db.get(ExamParticipant, (eid, 10)).homework_due_at = now - timedelta(seconds=1)
        else:
            db.add(ExamAttempt(student_id=10, exam_id=eid, started_at=now, deadline_at=old, answers={},
                               status="submitted" if via == "submitted" else "in_progress"))

    path = "/schedule/permanent-transfers"
    def choice(uid):
        data = client.get(path + "/options", headers=authorization(uid)).json()
        target = next(item for item in data["options"] if item["class_id"] == 101)
        return {"target_class_id": 101, "expected_current_enrollment_id": data["current_enrollment_id"],
                "expected_first_session": target["first_session"]}
    if via == "group":
        requests = {uid: ConfirmPermanentTransferRequest.model_validate(choice(uid)) for uid in (10, 13)}
        assert set(_move_group(factory, requests, 101)) == {10, 13}
    elif via == "end":
        url = "/teacher/classes/100/end"
        assert client.get(url + "-preview", headers=authorization()).status_code == 409
        with factory.begin() as db:
            db.query(ClassEnrollment).filter_by(student_id=12).delete()
        revision = client.get(url + "-preview", headers=authorization()).json()["revision"]
        result = client.put(url, headers=authorization(), json=dict(reason="merge", revision=revision,
                            decisions=[dict(id=uid, outcome="transfer", target=101) for uid in (10, 13)]))
        assert result.status_code == 200, result.text
    elif via == "reassign":
        url = "/teacher/students/10/enrollment"
        for action in ("leave", "assign"):
            data = client.get(url, headers=authorization()).json()
            result = client.post(url, headers=authorization(), json={
                "action": action, "version": data["version"], "class_id": 101 if action == "assign" else None,
                "enrollment_id": data["permanent"]["current_enrollment_id"]})
            assert result.status_code == 204, result.text
    else:
        result = client.post("/teacher/students/10/enrollment/permanent" if via == "teacher" else path,
                             headers=authorization(1 if via == "teacher" else 10), json=choice(10))
        assert result.is_success, result.text
    with factory.begin() as db:
        row = db.get(ExamParticipant, (eid, 10))
        assert db.get(ExamParticipant, (fixed, 10)).homework_due_at is None
        assert db.get(Exam, fixed).closes_at == new
        if via in ("submitted", "expired"):
            assert row.homework_due_at == (old if via == "submitted" else now - timedelta(seconds=1))
            return
        if via in ("no_schedule", "earlier"):
            assert row.homework_session_id is None and row.homework_due_at == old
            if via == "earlier":
                new = now + timedelta(minutes=15)
            db.add(ClassSession(id=2, class_id=101, teaching_week=1, topic="Ôn tập",
                                starts_at=new, ends_at=new + timedelta(hours=1)))
            # Adding lessons happens after the transfer, even when the HTTP calls cross a second.
            attach_new_lessons(db, db.get(Class, 101), center_local_now() + timedelta(seconds=1))
        if via == "earlier":
            assert row.homework_session_id == 2 and row.homework_due_at == old
            return
        assert row.homework_session_id == 2 and row.homework_due_at == new
        assert db.get(Exam, eid).closes_at == new
        assert db.get(ExamParticipant, (eid, 13)).homework_due_at == (new if via in ("group", "end") else old)
        attempt = db.scalar(select(ExamAttempt).where(ExamAttempt.exam_id == eid))
        assert attempt.deadline_at == now + timedelta(minutes=90)
        db.get(ClassSession, 2).starts_at = now + timedelta(minutes=20)
        refresh_lesson_deadlines(db, [2], center_local_now() + timedelta(seconds=2))
        from app.models.notification import Notification
        reminders = db.scalars(select(Notification).where(
            Notification.user_id == 10, Notification.title == "Thay đổi hạn bài tập",
        )).all()
        assert len(reminders) == 2 and all(n.href == f"/student-exams#exam-{eid}" for n in reminders)
        assert attempt.deadline_at == now + timedelta(minutes=20)
    rows = client.get("/student/exams", headers=authorization(10)).json()
    assert next(r for r in rows if r["exam_id"] == eid)["homework_due_at"][:19] == (now + timedelta(minutes=20)).isoformat()


def legacy_homework(client, factory, students):
    # Pre-migration homework had a shared window and permitted an individual audience.
    eid, version = ready_draft(client, audience={"student_ids": students})
    assert client.post(f"/teacher/exams/{eid}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).is_success
    with factory.begin() as db:
        db.get(Exam, eid).kind = "homework"
    return eid


def test_homework_batch_keeps_latest_attempt_and_receipt_private(publish_api):
    from app.modules.exams.student.room.router import _read_exams

    client, factory = publish_api
    exam_id = legacy_homework(client, factory, [10, 12, 13])
    with factory.begin() as db:
        exam = db.get(Exam, exam_id)
        for student, number, receipt in [(10, 1, "first"), (10, 2, None), (13, 1, "other")]:
            db.add(ExamAttempt(
                exam_id=exam_id, student_id=student, attempt_no=number, answers={},
                started_at=exam.opens_at, deadline_at=exam.closes_at, receipt_code=receipt,
                status="submitted" if receipt else "in_progress", submitted_at=exam.opens_at if receipt else None,
            ))

    items = _read_exams(factory, {10, 11, 12, 13})
    assert items[11] == []
    assert items[12][0].attempt_id is None
    assert items[10][0].state == "in_progress"
    assert items[10][0].receipt_code is None
    assert items[13][0].homework_status == "submitted"
    assert items[13][0].receipt_code == "other"
    assert items[13][0].next_change_ms is None


def test_homework_refresh_follows_server_boundaries(publish_api):
    from app.modules.exams.student.room.router import get_room_service

    client, factory = publish_api
    eid = legacy_homework(client, factory, [10, 12])
    with factory.begin() as db:
        exam = db.get(Exam, eid)
        start = exam.opens_at
        exam.early_entry = True
        exam.closes_at = start + timedelta(hours=25)
        db.add(ExamAttempt(exam_id=eid, student_id=12, answers={}, started_at=start,
                           deadline_at=start + timedelta(minutes=20), status="in_progress"))

    def read(seconds, uid=10):
        with factory() as db:
            service = get_room_service(db)
            service.now_fn = lambda: start + timedelta(seconds=seconds)
            row, = service.list_exams({uid})[uid]
            return row.state, row.homework_status, row.next_change_ms

    assert read(-601) == ("upcoming", "pending", 1000)
    assert read(-600) == ("lobby", "pending", 600000)
    assert read(0) == ("open", "pending", 3600000)
    assert read(3600) == ("open", "due_soon", 86400000)
    assert read(90000) == ("closed", "overdue", None)
    assert read(1199, 12) == ("in_progress", "pending", 1000)
    assert read(1200, 12) == ("closed", "finalizing", None)


def test_result_export_includes_each_participant_and_uses_the_latest_attempt(publish_api):
    client, session_factory = publish_api
    exam_id, version = ready_draft(client, audience={"student_ids": [10, 12, 13]})
    url = f"/teacher/exams/{exam_id}/results/export"
    assert client.get(url, headers=authorization()).status_code == 404
    assert client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200

    with session_factory.begin() as db:
        db.get(User, 10).full_name = "[TEST] Nguyễn An"
        db.get(Student, 10).date_of_birth = date(2009, 3, 14)
        db.get(Student, 10).school_name = "THPT Thử"
        db.get(Student, 12).date_of_birth = date(2009, 5, 22)
        exam = db.get(Exam, exam_id)
        for student_id, attempt_no, status, score in (
            (10, 1, "submitted", 8), (10, 2, "auto_submitted", 0),
            (13, 1, "submitted", 7), (13, 2, "in_progress", None),
        ):
            db.add(ExamAttempt(
                exam_id=exam_id, student_id=student_id, attempt_no=attempt_no, status=status,
                started_at=exam.opens_at, deadline_at=exam.closes_at, answers={},
                submitted_at=exam.opens_at if status != "in_progress" else None,
                score=score, max_score=10 if score is not None else None,
            ))

    response = client.get(url, headers=authorization())
    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"
    assert {row["full_name"]: row for row in response.json()} == {
        "[TEST] Nguyễn An": {"student_id": 10, "school_name": "THPT Thử", "class_id": 100, "full_name": "[TEST] Nguyễn An", "class_name": "12A", "date_of_birth": "2009-03-14", "score": "0.00", "max_score": "10.00"},
        "U12": {"student_id": 12, "school_name": None, "class_id": None, "full_name": "U12", "class_name": None, "date_of_birth": "2009-05-22", "score": None, "max_score": None},
        "U13": {"student_id": 13, "school_name": None, "class_id": None, "full_name": "U13", "class_name": None, "date_of_birth": None, "score": None, "max_score": None},
    }
    assert len(response.json()) == 3
    assert client.get(url, headers=authorization(2)).status_code == 404
    assert client.get(url, headers=authorization(10)).status_code == 403
    assert client.get(url).status_code == 401

    history = client.get(f"/teacher/exams/{exam_id}/results", headers=authorization()).json()
    assert [(row["attempt_no"], row["class_name"]) for row in history if row["student_id"] == 10] == [(1, "12A"), (2, "12A")]


def test_published_paper_answers_change_keeps_the_old_key_and_stays_complete(publish_api):
    client, session_factory = publish_api
    exam_id, version = ready_draft(client)
    assert client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200
    url = f"/teacher/exams/{exam_id}/answer-key"
    paper_version = client.get(url, headers=authorization()).json()["version"]

    # Đề đã phát hành không được thiếu đáp án.
    cleared = client.put(url, headers=authorization(), json={"version": paper_version, "answers": {"1.1": None}})
    assert cleared.status_code == 422
    # Gửi lại đúng đáp án đang có: không tăng phiên bản, không lưu bản cũ.
    same = client.put(url, headers=authorization(), json={"version": paper_version, "answers": {"1.1": "B"}})
    assert same.status_code == 200 and same.json()["version"] == paper_version and same.json()["regraded"] == 0

    changed = client.put(url, headers=authorization(), json={"version": paper_version, "answers": {"1.1": "C"}})
    assert changed.status_code == 200, changed.text
    assert changed.json()["answers"] == {"1.1": "C"} and changed.json()["version"] == paper_version + 1
    with session_factory() as db:
        revision = db.scalars(select(ExamGradingRevision)).one()
        assert (revision.exam_id, revision.version, revision.key, revision.replaced_by) == (exam_id, 1, KEY, 1)
        assert db.get(ExamGradingKey, exam_id).version == 2
        assert db.get(ExamAnswerKey, 50).version == 1
    # Phiên bản cũ thì báo xung đột, không ghi đè.
    assert client.put(url, headers=authorization(), json={"version": paper_version, "answers": {"1.1": "D"}}).status_code == 409
    # Giáo viên khác không thấy đề.
    assert client.put(url, headers=authorization(2), json={"version": paper_version + 1, "answers": {"1.1": "D"}}).status_code == 404


def test_inactive_chosen_student_is_skipped_and_reported(publish_api):
    client, session_factory = publish_api
    exam_id, version = ready_draft(client, audience={"class_ids": [100], "student_ids": [13]})
    with session_factory.begin() as db:  # khóa học sinh 13 sau khi đã chọn
        db.get(User, 13).is_active = False
    response = client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert response.json()["skipped_student_ids"] == [13] and response.json()["participants"] == 1


@pytest.mark.parametrize(
    "overrides, problem",
    [
        ({"title": None}, "chưa có tên kỳ thi"),
        ({"paper_id": None}, "chưa chọn đề"),
        ({"duration_minutes": 180}, "thời lượng làm bài dài hơn khung mở phòng"),
        ({"audience": None}, "chưa có học sinh dự thi (lớp trống hoặc chưa chọn ai)"),
        ({"closes_at": None, "opens_at": None}, "chưa đủ giờ mở và giờ đóng phòng"),
    ],
)
def test_incomplete_exam_is_not_published(publish_api, overrides, problem):
    client, session_factory = publish_api
    exam_id, version = ready_draft(client, **overrides)
    response = client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert response.status_code == 422
    assert problem in response.json()["detail"]["problems"]
    with session_factory() as db:
        assert db.get(Exam, exam_id).status == "draft"
        assert db.get(ExamPaper, 50).status == "draft"
        assert db.scalar(select(func.count()).select_from(ExamParticipant)) == 0


def test_paper_without_full_answers_blocks_publishing(publish_api):
    client, session_factory = publish_api
    with session_factory.begin() as db:
        db.get(ExamAnswerKey, 50).key = {}
    exam_id, version = ready_draft(client)
    response = client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert response.status_code == 422
    assert response.json()["detail"]["missing_questions"] == ["1.1"]


def test_switching_from_bank_to_upload_requires_review_before_publish(publish_api, tmp_path, monkeypatch):
    from exam_documents import make_pdf

    monkeypatch.setattr(settings, "exam_source_storage_root", tmp_path)
    (tmp_path / "1").mkdir()
    path = tmp_path / "1/new.pdf"
    path.write_bytes(b"%PDF-1.4\n%%EOF")
    client, session_factory = publish_api
    with session_factory.begin() as db:
        db.get(ExamPaper, 50).visibility = "bank"
        db.add(ExamSourceFile(
            id=91, owner_id=1, kind="pdf", original_name="new.pdf", sha256="1" * 64,
            size_bytes=10, storage_path="1/new.pdf", created_at=center_local_now(),
        ))
    exam_id, version = ready_draft(client)
    draft_url = f"/teacher/exams/{exam_id}"
    headers = authorization()
    updated = client.put(draft_url, headers=headers, json={"version": version, "source_file_id": 91})
    assert updated.status_code == 200
    assert updated.json()["paper_id"] is None
    assert updated.json()["source_file_id"] == 91
    version = updated.json()["version"]
    assert client.post(f"{draft_url}/publish", headers=headers, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 422

    saved = client.post("/teacher/exams/papers", headers=headers, json={
        "client_key": str(uuid.uuid4()), "title": "Đề mới", "source_file_id": 91,
        "sections": [{"questions": [{"page": 2, "number": 1, "type": "multiple_choice", "answer": "C"}]}],
    })
    assert saved.status_code == 201, saved.text
    new_paper_id = saved.json()["paper_id"]
    attached = client.put(draft_url, headers=headers, json={"version": version, "paper_id": new_paper_id})
    assert attached.status_code == 200
    rejected = client.post(f"{draft_url}/publish", headers=headers, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": attached.json()["version"]})
    assert rejected.status_code == 422 and "PDF" in rejected.text
    with session_factory() as db:
        assert db.get(Exam, exam_id).status == "draft"
        assert not db.scalar(select(ExamParticipant).where(ExamParticipant.exam_id == exam_id))
    path.write_bytes(make_pdf([["Cover"]]))
    missing_page = client.post(f"{draft_url}/publish", headers=headers, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": attached.json()["version"]})
    assert missing_page.status_code == 422 and "trang 2" in missing_page.text
    path.write_bytes(make_pdf([["Cover"], ["Question 1"]]))
    from app.modules.exams.teacher.imports.service import _PUBLISH_SLOT, _READER_SLOTS

    with _PUBLISH_SLOT:
        busy = client.post(f"{draft_url}/publish", headers=headers, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": attached.json()["version"]})
    assert busy.status_code == 503
    with _READER_SLOTS, _READER_SLOTS:
        published = client.post(f"{draft_url}/publish", headers=headers, json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": attached.json()["version"]})
    assert published.status_code == 200
    with session_factory() as db:
        assert db.get(Exam, exam_id).paper_id == new_paper_id
        assert db.get(ExamPaper, 50).visibility == "bank"
        assert db.get(ExamAnswerKey, 50).key == KEY


def test_publish_rejects_legacy_draft_with_an_unrelated_uploaded_source(publish_api):
    client, session_factory = publish_api
    exam_id, version = ready_draft(client)
    with session_factory.begin() as db:
        db.add(ExamSourceFile(
            id=91, owner_id=1, kind="pdf", original_name="new.pdf", sha256="1" * 64,
            size_bytes=10, storage_path="new.pdf", created_at=center_local_now(),
        ))
        db.flush()
        db.get(Exam, exam_id).source_file_id = 91

    published = client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert published.status_code == 422
    assert "chưa duyệt xong tệp đề đang chọn" in published.json()["detail"]["problems"]
    with session_factory() as db:
        assert db.get(Exam, exam_id).status == "draft"
        assert db.get(ExamPaper, 50).status == "draft"


def test_publish_permissions_and_stale_version(publish_api):
    client, _ = publish_api
    exam_id, version = ready_draft(client)
    assert client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(2), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 404
    assert client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(10), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 403
    assert client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version + 5}).status_code == 409


@pytest.mark.skipif(os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head")
def test_parallel_publish_clicks_create_one_participant_list_on_mysql(monkeypatch):
    engine = create_engine(settings.database_url, pool_size=10)
    factory = sessionmaker(bind=engine)
    tag = uuid.uuid4().int % 10**6
    ids = {"teacher": 9_000_000 + tag, "student": 9_100_000 + tag, "paper": 9_200_000 + tag}
    now = center_local_now().replace(microsecond=0)
    with factory.begin() as db:
        db.add(User(id=ids["teacher"], full_name="gv", phone_number=f"t{tag}", hashed_password="x", role=UserRole.TEACHER,
                    is_active=True, must_change_password=False))
        db.add(User(id=ids["student"], full_name="hs", phone_number=f"s{tag}", hashed_password="x", role=UserRole.STUDENT,
                    is_active=True, must_change_password=False))
        db.flush()
        db.add(Student(user_id=ids["student"], grade=12))
        db.add(ExamPaper(id=ids["paper"], created_by=ids["teacher"], title="Đề", kind="structured", structure=STRUCTURE,
                         structure_hash="0" * 64, created_at=now, visibility="private"))
        db.flush()
        db.add(ExamAnswerKey(paper_id=ids["paper"], key=KEY, scoring={}, version=1))
        exam = Exam(created_by=ids["teacher"], title="Thi", paper_id=ids["paper"], opens_at=now + timedelta(days=1),
                    closes_at=now + timedelta(days=1, hours=2), duration_minutes=90, status="draft", version=1,
                    created_at=now, audience={"class_ids": [], "student_ids": [ids["student"]]})
        db.add(exam)
        db.flush()
        ids["exam"] = exam.id
    from app.modules.exams.teacher.drafts.repository import ExamDraftRepository
    from app.modules.exams.teacher.drafts.schemas import PublishExamRequest
    from app.modules.exams.teacher.drafts.service import ExamDraftService
    from app.modules.exams.teacher.papers.repository import PaperRepository

    barrier = threading.Barrier(6)
    results: list = []

    def worker():
        with Session(engine) as db:
            barrier.wait(timeout=30)
            try:
                results.append(ExamDraftService(ExamDraftRepository(db), PaperRepository(db)).publish(
                    ids["teacher"], ids["exam"], PublishExamRequest(version=1, bank_grade=12, bank_category="Tổng ôn")).participants)
            except Exception as exc:  # noqa: BLE001
                results.append(exc)

    threads = [threading.Thread(target=worker) for _ in range(6)]
    try:
        [t.start() for t in threads]
        [t.join(timeout=60) for t in threads]
        assert results == [1] * 6, results
        with Session(engine) as db:
            assert db.scalar(select(func.count()).select_from(ExamParticipant).where(ExamParticipant.exam_id == ids["exam"])) == 1
    finally:
        with factory.begin() as db:
            db.execute(delete(ExamParticipant).where(ExamParticipant.exam_id == ids["exam"]))
            db.execute(delete(Exam).where(Exam.id == ids["exam"]))
            db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id == ids["paper"]))
            db.execute(delete(ExamPaper).where(ExamPaper.id == ids["paper"]))
            db.execute(delete(Student).where(Student.user_id == ids["student"]))
            db.execute(delete(User).where(User.id.in_([ids["teacher"], ids["student"]])))
        engine.dispose()


# ----- Cho học sinh xem cả trang đề Word -----

def _review(questions):
    """Kết quả đọc lại tệp Word lúc phát hành, dạng DocxReviewResponse."""
    return {"flags": [], "sections": [{"title": "PHẦN I", "exam": 1, "questions": [
        {"number": number, "kind": "multiple_choice", "stem": [], "options": {}, "flags": [],
         "answer": {"status": "missing", "value": None}, **extra}
        for number, extra in questions
    ]}]}


@pytest.fixture
def page_view_api(publish_api, monkeypatch, tmp_path):
    """Đề Word 92 hai câu đã duyệt; bộ đọc và LibreOffice được thay bằng hàm giả có ghi lại lượt gọi."""
    from app.modules.exams.teacher.imports.service import ExamImportService

    client, session_factory = publish_api
    with session_factory.begin() as db:
        db.add(ExamSourceFile(id=92, owner_id=1, kind="docx", original_name="de.docx", sha256="2" * 64,
                              size_bytes=10, storage_path="de.docx", created_at=center_local_now()))
    block = {"kind": "text", "text": "Phương án", "ref": "", "latex": "", "needs_conversion": False}
    saved = client.post("/teacher/exams/papers", headers=authorization(), json={
        "client_key": str(uuid.uuid4()), "title": "Đề Word", "source_file_id": 92,
        "sections": [{"title": "PHẦN I", "questions": [
            {"number": number, "type": "multiple_choice", "answer": "B",
             "content": {"stem": [], "options": {label: [block] for label in "ABCD"}}}
            for number in (1, 2)
        ]}],
    })
    assert saved.status_code == 201, saved.text
    state = {"review": _review([(1, {}), (2, {})]), "preview_error": None, "calls": []}

    def read_review(self, owner_id, source_file_id, kind):
        state["calls"].append(("review", source_file_id, kind))
        return state["review"]

    def read_docx_preview(self, owner_id, source_file_id):
        state["calls"].append(("preview", source_file_id))
        if state["preview_error"]:
            raise state["preview_error"]
        return tmp_path / "preview.pdf"

    monkeypatch.setattr(ExamImportService, "read_review", read_review)
    monkeypatch.setattr(ExamImportService, "read_docx_preview", read_docx_preview)

    def draft(**overrides):
        fields = {"paper_id": saved.json()["paper_id"], "source_file_id": 92, "shuffle_questions": False, "page_view": True}
        return ready_draft(client, **{**fields, **overrides})

    def publish(exam_id, version):
        return client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(), json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})

    return client, session_factory, state, draft, publish


def test_page_view_choice_is_saved_with_the_draft(page_view_api):
    client, _, _, draft, _ = page_view_api
    exam_id, _ = draft()
    assert client.get(f"/teacher/exams/{exam_id}", headers=authorization()).json()["page_view"] is True


def test_clean_word_file_is_published_with_page_view_and_a_ready_pdf(page_view_api):
    _, session_factory, state, draft, publish = page_view_api
    exam_id, version = draft()
    response = publish(exam_id, version)
    assert response.status_code == 200, response.text
    assert state["calls"] == [("review", 92, "docx"), ("preview", 92)]  # PDF tạo sẵn lúc phát hành
    with session_factory() as db:
        assert db.get(Exam, exam_id).page_view is True


@pytest.mark.parametrize("questions, overrides, problem", [
    ([(1, {"has_solution": True}), (2, {})], {}, "dấu đáp án hoặc lời giải"),  # lời giải tự luận
    ([(1, {"answer": {"status": "suggested", "value": "B"}}), (2, {})], {}, "dấu đáp án hoặc lời giải"),
    ([(1, {}), (3, {})], {}, "trùng loại và thứ tự"),
    ([(1, {}), (2, {})], {"shuffle_questions": True}, "tắt đảo câu"),
    ([(1, {}), (2, {})], {"shuffle_questions": None}, "tắt đảo câu"),
])
def test_page_view_is_refused_when_students_could_see_answers_or_a_different_paper(page_view_api, questions, overrides, problem):
    _, session_factory, state, draft, publish = page_view_api
    state["review"] = _review(questions)
    exam_id, version = draft(**overrides)
    response = publish(exam_id, version)
    assert response.status_code == 422
    assert any(problem in message for message in response.json()["detail"]["problems"])
    assert ("preview", 92) not in state["calls"]
    with session_factory() as db:
        exam = db.get(Exam, exam_id)
        assert exam.status == "draft" and exam.page_view is True  # nháp giữ lựa chọn để cô sửa tệp rồi thử lại


def test_page_view_is_refused_when_the_pdf_cannot_be_prepared(page_view_api):
    from app.modules.exams.source_files.exceptions import OfficeConverterUnavailable

    _, session_factory, state, draft, publish = page_view_api
    state["preview_error"] = OfficeConverterUnavailable()
    exam_id, version = draft()
    response = publish(exam_id, version)
    assert response.status_code == 422
    assert any("chưa chuẩn bị được PDF" in message for message in response.json()["detail"]["problems"])
    with session_factory() as db:
        assert db.get(Exam, exam_id).status == "draft"


def test_exam_without_page_view_does_not_read_the_file_again(page_view_api):
    _, session_factory, state, draft, publish = page_view_api
    exam_id, version = draft(page_view=False)
    assert publish(exam_id, version).status_code == 200
    assert state["calls"] == []
    with session_factory() as db:
        assert db.get(Exam, exam_id).page_view is False

@pytest.mark.parametrize("weekly", [False, True])
def test_insertion_preserves_promised_deadline_and_new_homework_uses_new_slot(publish_api, weekly):
    client, factory = publish_api
    new = (center_local_now() + timedelta(days=1)).replace(hour=14, minute=0, second=0, microsecond=0)
    old = new + timedelta(days=1)
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=100, teaching_week=1, topic="Đạo hàm",
                            starts_at=old, ends_at=old+timedelta(hours=3)))
    def publish():
        eid, version = ready_draft(client, kind="homework", homework_week=8, opens_at=None,
                                   closes_at=None, audience={"class_ids": [100]})
        result = client.post(f"/teacher/exams/{eid}/publish", headers=authorization(),
            json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
        assert result.status_code == 200, result.text
        return eid
    first = publish()
    day = new.date().isoformat()
    if weekly:
        path = "/teacher/classes/100/weekly"
        revision = client.get(path, headers=authorization()).json()["revision"]
        result = client.put(path, headers=authorization(), json=dict(mode="append", revision=revision,
            first=day, last=day, slots=[dict(weekday=(new.weekday()+1)%7, shift="afternoon")]))
    else:
        result = client.post("/teacher/classes/100/sessions/insert", headers=authorization(),
            json=dict(day=day, shift="afternoon", expected_week=1, shifts_later=True, request_id=str(uuid.uuid4())))
    assert result.status_code == 200, result.text
    second = publish()
    with factory() as db:
        a, b = [db.get(ExamParticipant, (eid, 10)) for eid in (first, second)]
        assert (a.homework_due_at, a.homework_session_id) == (old, 1)
        assert b.homework_due_at == new and b.homework_session_id != 1
        assert db.get(Exam, first).homework_week == 8


@pytest.mark.parametrize("days", [1, 3])
def test_makeup_rebinds_open_homework_without_shortening_promised_date(publish_api, days):
    client, factory = publish_api
    today = center_local_now().replace(hour=14, minute=0, second=0, microsecond=0)
    old = today + timedelta(days=2)
    new = today + timedelta(days=days)
    with factory.begin() as db:
        db.add(ClassSession(id=1, class_id=100, teaching_week=1, topic="Đạo hàm",
                            starts_at=old, ends_at=old+timedelta(hours=3)))
    eid, version = ready_draft(client, kind="homework", homework_week=1, opens_at=None,
                               closes_at=None, audience={"class_ids": [100]})
    result = client.post(f"/teacher/exams/{eid}/publish", headers=authorization(),
        json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert result.status_code == 200, result.text
    with factory.begin() as db:
        db.get(ClassSession, 1).status = "cancelled"
    result = client.post("/teacher/sessions/1/makeup", headers=authorization(),
                         json=dict(target_date=new.date().isoformat(), target_shift="afternoon"))
    assert result.status_code == 200, result.text
    with factory() as db:
        participant = db.get(ExamParticipant, (eid, 10))
        assert participant.homework_due_at == max(old, new)
        assert db.get(ClassSession, participant.homework_session_id).makeup_for_session_id == 1


def publish_shared(client, **kwargs):
    eid, version = ready_draft(client, **kwargs)
    url = f"/teacher/exams/{eid}"
    published = client.post(url + "/publish", headers=authorization(), json={
        "bank_grade": 12, "bank_category": "Tổng ôn", "version": version})
    assert published.status_code == 200, published.text
    return eid, url + "/answer-key"


def test_exam_keys_isolate_released_results_bank_and_future_publication(publish_api, monkeypatch):
    from app.models.exam_attempt import ExamGradeHistory
    from app.models.notification import Notification
    from app.modules.exams.attempts.repository import AttemptRepository

    client, factory = publish_api
    client.headers.update(authorization())
    eid, url = publish_shared(client)
    sibling, other = publish_shared(client)
    now = center_local_now()
    with factory.begin() as db:
        for exam_id in (eid, sibling):
            exam = db.get(Exam, exam_id)
            exam.opens_at = now - timedelta(hours=3)
            exam.closes_at = now - timedelta(hours=1)
            exam.results_visible_at = now - timedelta(minutes=5)
            for student in (10, 13):
                db.add(ExamAttempt(student_id=student, exam_id=exam_id, started_at=exam.opens_at,
                                   deadline_at=exam.closes_at, submitted_at=exam.closes_at, status="submitted",
                                   receipt_code=f"X{exam_id}{student}", answers={"1.1": "B" if student == 10 else "D"},
                                   score=0.25 if student == 10 else 0, max_score=0.25))
    data = client.get(url).json()
    assert data["submitted"] == 2 and data["released"]
    change = dict(version=data["version"], answers={"1.1": "C"})
    assert client.put(url, json=change).status_code == 409
    change["confirm_released"] = True
    assert client.put(url, json=change, headers=authorization(10)).status_code == 403
    with monkeypatch.context() as patch:
        def fail(*args, **kwargs):
            raise RuntimeError("history unavailable")
        patch.setattr(AttemptRepository, "add_grade_history", fail)
        assert client.put(url, json=change).status_code == 500
    assert client.get(url).json() == data
    saved = client.put(url, json=change)
    assert saved.status_code == 200, saved.text
    assert saved.json()["regraded"] == 2 and saved.json()["changed_students"] == 1
    assert client.put(url, json=change).status_code == 409
    for uid, count in ((10, 1), (13, 0), (11, 0)):
        items = client.get("/notifications", headers=authorization(uid)).json()["items"]
        changes = [item for item in items if item["title"] == "Điểm bài thi đã thay đổi"]
        assert len(changes) == count
        if changes:
            assert changes[0]["href"] == f"/student-exams#exam-{eid}" and not changes[0]["is_read"]
    assert client.get(other).json()["answers"] == {"1.1": "B"}
    bank = "/teacher/exams/papers/50"
    source = client.get(bank).json()
    assert source["answers"] == {"1.1": "B"}
    edit = dict(version=source["version"], answers={"1.1": "D"})
    assert client.put(bank + "/answers", json=edit).status_code == 409
    assert client.put(bank + "/answers", json=dict(edit, scope="bank")).json()["regraded"] == 0
    _, future = publish_shared(client)
    assert [client.get(path).json()["answers"]["1.1"] for path in (url, other, future)] == ["C", "B", "D"]
    with factory.begin() as db:
        rows = list(db.scalars(select(ExamAttempt).order_by(ExamAttempt.exam_id, ExamAttempt.student_id)))
        assert [row.score for row in rows] == [0, 0, 0.25, 0]
        assert all(row.receipt_code == f"X{row.exam_id}{row.student_id}" for row in rows)
        assert set(db.scalars(select(ExamGradeHistory.attempt_id))) == {r.id for r in rows[:2]}
        assert list(db.scalars(select(Notification.user_id).where(Notification.title == "Điểm bài thi đã thay đổi"))) == [10]
        db.get(Exam, eid).status = "cancelled"
    assert client.get(url).status_code == 409
    assert client.put(url, json=dict(change, version=data["version"] + 1)).status_code == 409


def test_exam_key_rechecks_assistant_after_preview(assistant_api):
    client, factory = assistant_api
    _, url = publish_shared(client, audience={"class_ids": [100]})
    data = client.get(url).json()
    saved = client.put(url, json=dict(version=data["version"], answers={"1.1": "A"}))
    assert saved.status_code == 200, saved.text
    with factory.begin() as db:
        db.get(Class, 100).assistant_id = None
    assert client.get(url).status_code == 404
    assert client.put(url, json=dict(version=saved.json()["version"], answers={"1.1": "D"})).status_code == 404


def test_homework_regrade_uses_own_scale_and_waits_for_result_release(publish_api):
    client, factory = publish_api
    client.headers.update(authorization())
    _, first = publish_shared(client)
    bank = "/teacher/exams/papers/50"
    current = client.get(bank).json()
    scale = {"total": "10", "sections": [{"points": "10", "weights": {"1.1": "1"}}]}
    saved = client.put(bank + "/scoring", json=dict(version=current["version"], scoring=scale))
    assert saved.status_code == 200, saved.text
    now = center_local_now()
    eid, homework = publish_shared(client, kind="homework", homework_mode="fixed", homework_week=8,
                                    opens_at=None, closes_at=(now + timedelta(days=2)).isoformat(),
                                    audience={"class_ids": [100]})
    assert client.get(first).json()["exam_scale"] is None
    key = client.get(homework).json()
    assert key["exam_scale"]["total"] == "10"
    with factory.begin() as db:
        db.add(ExamAttempt(student_id=10, exam_id=eid, started_at=now, deadline_at=now + timedelta(hours=1),
                           submitted_at=now, status="auto_submitted", score=0, max_score=10, answers={"1.1": "D"}))
    changed = client.put(homework, json={"version": key["version"], "answers": {"1.1": "D"}})
    assert changed.status_code == 200 and changed.json()["changed_students"] == 1
    with factory() as db:
        assert db.scalars(select(ExamAttempt.score).where(ExamAttempt.exam_id == eid)).one() == 10
    assert client.get(first).json()["answers"] == {"1.1": "B"}
    assert not any(row["title"] == "Điểm bài thi đã thay đổi"
                   for row in client.get("/notifications", headers=authorization(10)).json()["items"])


def test_published_exam_info_edit_and_remove_mistaken_student(publish_api):
    # Lát 3.1 sửa tên, mô tả; lát 3.2 gỡ học sinh giao nhầm khi em chưa làm bài.
    client, factory = publish_api
    eid, version = ready_draft(client)
    assert client.post(f"/teacher/exams/{eid}/publish", headers=authorization(),
                       json=dict(version=version, bank_grade=12, bank_category="Tổng ôn")).status_code == 200
    with factory() as db:
        version = db.get(Exam, eid).version
    info = f"/teacher/exams/{eid}/info"
    change = dict(version=version, title="  Kiểm tra   giữa kỳ ", description=" Mang máy tính ")
    for _ in range(2):  # Gửi lại cùng nội dung nhận kết quả cũ.
        assert client.put(info, headers=authorization(), json=change).status_code == 204
    with factory() as db:
        exam = db.get(Exam, eid)
        assert (exam.title, exam.description, exam.version) == ("Kiểm tra giữa kỳ", "Mang máy tính", version + 1)
    assert client.put(info, headers=authorization(), json=dict(change, title="Khác")).status_code == 409
    assert client.put(info, headers=authorization(), json=dict(change, title=" ")).status_code == 422
    assert client.put(info, headers=authorization(2), json=change).status_code in (403, 404)
    # Không sửa hoặc gỡ chéo: giáo viên khác và học sinh trong kỳ thi đều bị chặn.
    assert client.put(info, headers=authorization(10), json=change).status_code == 403
    assert client.delete(f"/teacher/exams/{eid}/students/13", headers=authorization(2)).status_code in (403, 404)
    assert client.delete(f"/teacher/exams/{eid}/students/13", headers=authorization(10)).status_code == 403
    deadline = dict(version=version, previous_close="2029-12-31T08:00:00+07:00", closes_at="2030-01-01T08:00:00+07:00")
    assert client.put(f"/teacher/exams/{eid}/homework-deadline", headers=authorization(2),
                      json=deadline).status_code in (403, 404)

    def students():
        rows = client.get(f"/teacher/exams/{eid}/monitor", headers=authorization()).json()["students"]
        return [row["student_id"] for row in rows]
    assert students() == [10, 13]
    with factory.begin() as db:
        now = center_local_now()
        db.add(ExamAttempt(exam_id=eid, student_id=10, attempt_no=1, started_at=now, deadline_at=now + timedelta(minutes=30),
                           status="in_progress", answers={}, answers_version=0, write_epoch=1, shuffle_seed=1))
    remove = f"/teacher/exams/{eid}/students/"
    assert client.delete(remove + "10", headers=authorization()).status_code == 409
    for _ in range(2):
        assert client.delete(remove + "13", headers=authorization()).status_code == 204
    assert students() == [10]
    with factory.begin() as db:
        db.get(Exam, eid).status = "cancelled"
    assert client.delete(remove + "10", headers=authorization()).status_code == 409
    assert client.put(info, headers=authorization(), json=dict(change, version=version + 1, title="Mới")).status_code == 409


def test_change_fixed_homework_deadline_keeps_submitted_and_moves_open_attempts(publish_api):
    # Lát 3.3: đổi hạn bài tập hạn cố định.
    client, factory = publish_api
    now = center_local_now().replace(microsecond=0)
    due = now + timedelta(minutes=60)
    eid, version = ready_draft(client, kind="homework", homework_mode="fixed", homework_week=8, opens_at=None,
                               closes_at=due.isoformat(), audience={"class_ids": [100]})
    assert client.post(f"/teacher/exams/{eid}/publish", headers=authorization(),
                       json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200
    started = now - timedelta(minutes=5)
    with factory.begin() as db:
        version = db.get(Exam, eid).version
        db.add_all([
            ExamAttempt(exam_id=eid, student_id=10, attempt_no=1, started_at=started - timedelta(minutes=40),
                        deadline_at=due, status="submitted", answers={}, answers_version=1, write_epoch=1,
                        shuffle_seed=1, submitted_at=now, score=5, max_score=10, receipt_code="R1"),
            ExamAttempt(exam_id=eid, student_id=10, attempt_no=2, started_at=started, deadline_at=due,
                        status="in_progress", answers={}, answers_version=0, write_epoch=1, shuffle_seed=2),
        ])
    url = f"/teacher/exams/{eid}/homework-deadline"

    def attempts():
        with factory() as db:
            return [(a.status, a.deadline_at, a.score) for a in db.scalars(
                select(ExamAttempt).where(ExamAttempt.exam_id == eid).order_by(ExamAttempt.attempt_no))]
    later = due + timedelta(minutes=120)
    body = dict(version=version, previous_close=due.isoformat(), closes_at=later.isoformat())
    assert client.put(url, headers=authorization(), json=body).json()["extended_attempts"] == 1
    assert client.put(url, headers=authorization(), json=body).json()["extended_attempts"] == 0  # gửi lại
    assert attempts() == [("submitted", due, 5), ("in_progress", started + timedelta(minutes=90), None)]
    sooner = now + timedelta(minutes=30)
    stale = dict(body, closes_at=sooner.isoformat())
    assert client.put(url, headers=authorization(), json=stale).status_code == 409
    body = dict(version=version + 1, previous_close=later.isoformat(), closes_at=sooner.isoformat())
    assert client.put(url, headers=authorization(), json=body).json()["extended_attempts"] == 1
    assert attempts()[1][1] == sooner and attempts()[0][1] == due
    past = dict(version=version + 2, previous_close=sooner.isoformat(), closes_at=(now - timedelta(minutes=1)).isoformat())
    assert client.put(url, headers=authorization(), json=past).status_code == 409
    exam_id, version = ready_draft(client)
    assert client.post(f"/teacher/exams/{exam_id}/publish", headers=authorization(),
                       json={"bank_grade": 12, "bank_category": "Tổng ôn", "version": version}).status_code == 200
    with factory() as db:
        version = db.get(Exam, exam_id).version
    other = dict(version=version, previous_close=due.isoformat(), closes_at=later.isoformat())
    assert client.put(f"/teacher/exams/{exam_id}/homework-deadline", headers=authorization(), json=other).status_code == 409
