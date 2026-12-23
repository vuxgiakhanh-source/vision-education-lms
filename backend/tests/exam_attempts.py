"""Shared MySQL exam scenario and concurrent attempt helpers."""
from __future__ import annotations

import os
import threading
import uuid
from datetime import datetime

import pytest
from sqlalchemy import create_engine, delete, func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import (
    ExamAttempt,
    ExamAttemptEvent,
    ExamGradeHistory,
    ExamLateSubmission,
)
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.user import User
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService

pytestmark = pytest.mark.skipif(
    os.getenv("SCHEDULE_MYSQL_TESTS") != "1", reason="cần MySQL đã chạy alembic upgrade head"
)

OPENS = datetime(2030, 1, 1, 8, 0)
CLOSES = datetime(2030, 1, 1, 10, 0)
KEY = {
    "q1": {"type": "multiple_choice", "correct": "B"},
    "q2": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
    "q3": {"type": "short_answer", "correct": "3,5"},
}
FULL_MARKS = {"q1": "B", "q2": {"a": True, "b": False, "c": True, "d": False}, "q3": "3,5"}  # 1.75 điểm


class Clock:
    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture(scope="module", name="engine")
def engine():
    eng = create_engine(settings.database_url, pool_size=40, max_overflow=0)
    yield eng
    eng.dispose()


@pytest.fixture(name="world")
def world(engine):
    """Giáo viên, 40 học sinh, một đề có khóa, một kỳ thi đã phát hành 08:00–10:00 (90 phút)."""
    tag = uuid.uuid4().hex[:8]
    ids: dict = {"students": []}
    with Session(engine) as db:
        def user(name: str, role: UserRole) -> int:
            u = User(full_name=name, phone_number=f"t{tag}{name}"[:30], hashed_password="x", role=role)
            db.add(u)
            db.flush()
            return u.id

        ids["teacher"] = user("gv", UserRole.TEACHER)
        ids["students"] = [user(f"hs{i}", UserRole.STUDENT) for i in range(40)]
        paper = ExamPaper(
            created_by=ids["teacher"], title="Đề thử", kind="structured", structure={}, structure_hash="0" * 64,
            status="locked", version=1, created_at=OPENS,
        )
        db.add(paper)
        db.flush()
        db.add(ExamAnswerKey(paper_id=paper.id, key=KEY, scoring={"multiple_choice": "0.25", "true_false": ["0", "0.1", "0.25", "0.5", "1"], "short_answer": "0.5"}, version=3))
        exam = Exam(
            paper_id=paper.id, created_by=ids["teacher"], title="Thi thử", opens_at=OPENS, closes_at=CLOSES,
            duration_minutes=90, status="published", version=1, created_at=OPENS,
        )
        db.add(exam)
        db.flush()
        from app.modules.exams.teacher.papers.repository import PaperRepository
        PaperRepository(db).freeze_key(exam.id, db.get(ExamAnswerKey, paper.id))
        for sid in ids["students"]:
            db.add(ExamParticipant(exam_id=exam.id, student_id=sid, added_via="student"))
        db.commit()
        ids["paper"], ids["exam"] = paper.id, exam.id

    yield ids

    with Session(engine) as db:
        exam_ids = [i for i in (ids["exam"], *ids.get("extra_exams", [])) if i]
        attempt_ids = db.scalars(select(ExamAttempt.id).where(ExamAttempt.exam_id.in_(exam_ids))).all()
        if attempt_ids:
            db.execute(delete(ExamGradeHistory).where(ExamGradeHistory.attempt_id.in_(attempt_ids)))
            db.execute(delete(ExamAttemptEvent).where(ExamAttemptEvent.attempt_id.in_(attempt_ids)))
            db.execute(delete(ExamLateSubmission).where(ExamLateSubmission.attempt_id.in_(attempt_ids)))
            db.execute(delete(ExamAttempt).where(ExamAttempt.id.in_(attempt_ids)))
        db.execute(delete(ExamParticipant).where(ExamParticipant.exam_id.in_(exam_ids)))
        db.execute(delete(Exam).where(Exam.id.in_(exam_ids)))
        paper_ids = [ids["paper"], *ids.get("extra_papers", [])]
        db.execute(delete(ExamAnswerKey).where(ExamAnswerKey.paper_id.in_(paper_ids)))
        db.execute(delete(ExamPaper).where(ExamPaper.id.in_(paper_ids)))
        db.execute(delete(User).where(User.id.in_([ids["teacher"], *ids["students"]])))
        db.commit()


# ----- trợ giúp -----
def service_for(db: Session, clock: Clock) -> AttemptService:
    return AttemptService(AttemptRepository(db), now_fn=clock)


def run_parallel(engine, clock: Clock, count: int, fn):
    """Chạy `fn(service, i)` ở `count` luồng, mỗi luồng một kết nối, cùng xuất phát nhờ Barrier."""
    barrier = threading.Barrier(count)
    results: list = [None] * count

    def worker(i: int) -> None:
        with Session(engine) as db:
            svc = service_for(db, clock)
            barrier.wait(timeout=30)
            try:
                results[i] = ("ok", fn(svc, i))
            except Exception as exc:  # noqa: BLE001 - test cần xem mọi loại lỗi
                results[i] = ("err", exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(count)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    assert all(r is not None for r in results), "có luồng không kết thúc"
    return results


def oks(results):
    return [r[1] for r in results if r[0] == "ok"]


def errs(results):
    return [r[1] for r in results if r[0] == "err"]


def start_attempt(engine, world, clock, index=0, device="dev-1"):
    with Session(engine) as db:
        return service_for(db, clock).start(world["exam"], world["students"][index], device)


def count(engine, model, *conds):
    with Session(engine) as db:
        return db.scalar(select(func.count()).select_from(model).where(*conds))


def fetch(engine, attempt_id):
    with Session(engine) as db:
        return db.get(ExamAttempt, attempt_id)
