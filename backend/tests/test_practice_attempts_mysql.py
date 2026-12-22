"""Tranh chấp của lượt tự luyện trên MySQL THẬT (REPEATABLE READ, khóa dòng). SQLite không tái hiện được.

Chạy bằng:
    SCHEDULE_MYSQL_TESTS=1 LMS_TEST_MYSQL_DATABASE=<tên DB có chữ test> pytest tests/test_practice_attempts_mysql.py
DB phải được `alembic upgrade head`.
"""

from __future__ import annotations

import os
import threading
import uuid
from datetime import timedelta

import pytest
from scripts import sweep_attempts
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core import clock
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.practice import (
    PracticeAttempt,
    PracticeCollection,
    PracticeQuestionEvent,
    PracticeRandomSet,
)
from app.models.student import Student
from app.models.user import User
from app.modules.practice.student.repository import StudentPracticeRepository
from app.modules.practice.student.schemas import (
    CollectionRequest,
    PracticeSubmitRequest,
    QuestionAction,
)
from app.modules.practice.student.service import GRACE, StudentPracticeService

pytestmark = pytest.mark.skipif(
    os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head"
)

STRUCTURE = {"sections": [{"title": "I", "questions": [
    {"id": "q1", "number": 1, "type": "multiple_choice", "options": ["A", "B", "C", "D"]},
]}]}


@pytest.fixture(scope="module")
def engine():
    eng = create_engine(settings.database_url, pool_size=5)
    yield eng
    eng.dispose()


@pytest.fixture
def world(engine):
    """Một học sinh khối 12 và một đề của cô đã thi xong, đã công bố điểm."""
    tag = uuid.uuid4().hex[:8]
    past = clock.center_local_now().replace(microsecond=0) - timedelta(days=3)
    with Session(engine) as db:
        teacher = User(full_name="GV", phone_number=f"p{tag}gv", hashed_password="x", role=UserRole.TEACHER,
                       must_change_password=False)
        student = User(full_name="HS", phone_number=f"p{tag}hs", hashed_password="x", role=UserRole.STUDENT,
                       must_change_password=False)
        db.add_all([teacher, student])
        db.flush()
        db.add(Student(user_id=student.id, grade=12))
        group = Class(name=f"12{tag}", grade=12, starts_at=past - timedelta(days=90))
        paper = ExamPaper(created_by=teacher.id, title="Đề", kind="structured", structure=STRUCTURE,
                          structure_hash="0" * 64, status="locked", visibility="bank", created_at=past)
        db.add_all([group, paper])
        db.flush()
        db.add(ExamAnswerKey(paper_id=paper.id, key={"q1": {"type": "multiple_choice", "correct": "B"}}, scoring={}))
        exam = Exam(paper_id=paper.id, created_by=teacher.id, title="Kỳ thi", status="published", opens_at=past,
                    closes_at=past + timedelta(hours=2), duration_minutes=45,
                    results_visible_at=past + timedelta(hours=3), created_at=past - timedelta(days=1))
        db.add(exam)
        db.flush()
        db.add(ExamParticipant(exam_id=exam.id, student_id=student.id, added_via="class", class_id=group.id))
        db.commit()
        ids = {"student": student.id, "teacher": teacher.id, "paper": paper.id, "class": group.id, "exam": exam.id}

    yield ids

    with Session(engine) as db:
        db.execute(delete(PracticeCollection).where(PracticeCollection.student_id == ids["student"]))
        db.execute(delete(PracticeRandomSet).where(PracticeRandomSet.student_id == ids["student"]))
        db.execute(delete(PracticeQuestionEvent).where(PracticeQuestionEvent.student_id == ids["student"]))
        db.execute(delete(PracticeAttempt).where(PracticeAttempt.student_id == ids["student"]))
        db.execute(delete(ExamParticipant).where(ExamParticipant.exam_id == ids["exam"]))
        db.execute(delete(Exam).where(Exam.id == ids["exam"]))
        db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id == ids["paper"]))
        db.execute(delete(ExamPaper).where(ExamPaper.id == ids["paper"]))
        db.execute(delete(Class).where(Class.id == ids["class"]))
        db.execute(delete(Student).where(Student.user_id == ids["student"]))
        db.execute(delete(User).where(User.id.in_([ids["student"], ids["teacher"]])))
        db.commit()


def service(db: Session) -> StudentPracticeService:
    return StudentPracticeService(StudentPracticeRepository(db))


def test_background_sweep_waits_for_grace_and_uses_latest_committed_answers(engine, world, monkeypatch):
    now = clock.center_local_now().replace(microsecond=0)
    monkeypatch.setattr(clock, "center_local_now", lambda: now)
    with Session(engine) as db:
        attempt_id = service(db).start(world["student"], world["paper"]).attempt_id
        attempt = db.get(PracticeAttempt, attempt_id)
        attempt.deadline_at = now - GRACE
        db.commit()

    with Session(engine) as db:
        assert service(db).sweep_expired_batch(100) == (0, set())
    now += timedelta(microseconds=1)

    with Session(engine) as db:
        attempt = db.get(PracticeAttempt, attempt_id, with_for_update=True)
        attempt.answers = {"q1": "B"}
        attempt.answers_version += 1
        assert in_other_session(engine, lambda svc: svc.sweep_expired_batch(100)) == {"value": (0, set())}
        db.commit()

    signals = []

    def check_committed(topics):
        with Session(engine) as db:
            assert db.get(PracticeAttempt, attempt_id).status == "auto_submitted"
        signals.append(topics)

    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: sessionmaker(bind=engine))
    monkeypatch.setattr(sweep_attempts, "publish", check_committed)
    assert sweep_attempts.sweep_practice_once() == 1
    assert sweep_attempts.sweep_practice_once() == 0
    assert signals == [(f"practice-{world['student']}",)]
    with Session(engine) as db:
        result = service(db).get(world["student"], attempt_id)
        assert result.status == "auto_submitted"
        assert result.submitted_at == result.deadline_at
        assert result.answers == {"q1": "B"}
        assert result.answers_version == 1
        assert result.result.correct_count == 1
        assert db.get(PracticeAttempt, attempt_id).open_key is None


def in_other_session(engine, fn):
    """Chạy `fn(service)` trọn vẹn (kể cả commit) ở kết nối khác, trong lúc yêu cầu đầu đang giữ giao dịch."""
    out: dict = {}

    def run() -> None:
        with Session(engine) as db:
            try:
                out["value"] = fn(service(db))
            except Exception as exc:  # noqa: BLE001 - test cần xem mọi loại lỗi
                out["error"] = exc

    thread = threading.Thread(target=run)
    thread.start()
    thread.join(timeout=30)
    return out


def hook_once(target, name: str, before):
    real = getattr(target, name)
    fired: list = []

    def wrapper(*args, **kwargs):
        if not fired:
            fired.append(before())
        return real(*args, **kwargs)

    setattr(target, name, wrapper)
    return fired


def test_concurrent_collection_retry_uses_latest_committed_row(engine, world):
    sid = world["student"]
    request = CollectionRequest(id=uuid.uuid4(), title="Đề ghép", questions=[(world["paper"], "q1")])
    with Session(engine) as db:
        first = service(db)
        other_request = hook_once(first.repo, "lock_student", lambda: in_other_session(
            engine, lambda other: other.save_collection(sid, request)))
        first.save_collection(sid, request)
        assert other_request == [{"value": None}]
    with Session(engine) as db:
        [saved] = service(db).papers(sid).collections
        assert saved.id == request.id and saved.questions == request.questions


def test_start_race_returns_the_attempt_the_other_request_created(engine, world):
    sid, pid = world["student"], world["paper"]
    with Session(engine) as db:
        first = service(db)
        # Yêu cầu thứ nhất đã đọc "chưa có lượt" (mở ảnh chụp giao dịch) thì yêu cầu thứ hai mở lượt và commit.
        other = hook_once(first.repo, "grade", lambda: in_other_session(engine, lambda s: s.start(sid, pid)))
        state = first.start(sid, pid)
    assert "value" in other[0], other[0]
    assert state.attempt_id == other[0]["value"].attempt_id
    with Session(engine) as db:
        count = db.scalar(select(func.count()).select_from(PracticeAttempt).where(PracticeAttempt.student_id == sid))
    assert count == 1


def test_concurrent_submit_returns_the_same_result(engine, world):
    sid, pid = world["student"], world["paper"]
    with Session(engine) as db:
        attempt_id = service(db).start(sid, pid).attempt_id
    with Session(engine) as db:
        first = service(db)
        # Commit the competing submission after the first transaction read the attempt.
        other = hook_once(first.repo, "grading_paper", lambda: in_other_session(
            engine, lambda s: s.submit(sid, attempt_id, PracticeSubmitRequest(answers={"q1": "B"}, version=0))))
        state = first.submit(sid, attempt_id, PracticeSubmitRequest())
    assert "value" in other[0], other[0]
    winner = other[0]["value"]
    assert winner.status == state.status == "submitted"
    assert state.answers == winner.answers == {"q1": "B"}
    assert state.result == winner.result and state.result.correct_count == 1


@pytest.mark.parametrize("random_set", [False, True])
def test_same_question_request_is_counted_once_across_sessions(engine, world, random_set):
    sid, pid = world["student"], world["paper"]
    progress = {"key": uuid.uuid4(), "index": 0, "total": 1} if random_set else None
    request = QuestionAction(client_key=uuid.uuid4(), action="answer", answer="B", random_set=progress)
    with Session(engine) as db:
        first = service(db)
        other = hook_once(first.repo, "answer_key", lambda: in_other_session(
            engine, lambda s: s.question_action(sid, pid, "q1", request)))
        result = first.question_action(sid, pid, "q1", request)
    assert result == other[0]["value"]
    with Session(engine) as db:
        item = next(q for q in service(db).bank(sid) if q.paper_id == pid)
        assert item.checks == [(0, True)]
        if random_set:
            [entry] = service(db).history(sid)
            assert entry.correct == entry.checked == 1
            [review] = service(db).random_review(sid, entry.random_id)
            assert review.result["answer"] == "B"
