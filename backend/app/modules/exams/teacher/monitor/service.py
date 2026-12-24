"""Theo dõi phòng thi của giáo viên: danh sách, tiến độ, kết quả, bản nộp muộn. Chỉ đọc.

Thao tác lên lượt thi nằm ở `exams/teacher/control/service.py`.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from app.core.clock import center_local_now
from app.models.exam import Exam
from app.modules.exams.domain.exceptions import (
    ExamNotFound,
    InvalidTeacherAction,
)
from app.modules.exams.domain.grading import short_matches
from app.modules.exams.domain.integrity import FLAGGED, OK, assess
from app.modules.exams.domain.monitor import answered_count, classify
from app.modules.exams.domain.paper_view import build_exam_paper
from app.modules.exams.domain.receipt import content_digest

from .repository import MonitorRepository
from .schemas import (
    AddableStudent,
    ExamMonitorInfo,
    ExamResultExportRow,
    ExamResultReview,
    ExamResultRow,
    ExamState,
    LateSubmissionItem,
    TeacherExamItem,
)

MAX_EXTENSION_MINUTES = 240


def _exam_state(status: str, opens_at: datetime, closes_at: datetime, now: datetime) -> ExamState:
    if status == "cancelled":
        return "cancelled"
    if now < opens_at:
        return "upcoming"
    return "open" if now < closes_at else "ended"


def require_started_room(exam: Exam, now: datetime) -> None:
    if (
        exam.status != "published" or exam.opens_at is None or exam.closes_at is None
        or now < exam.opens_at
    ):
        raise InvalidTeacherAction("Chỉ bổ sung học sinh cho kỳ thi đã mở và chưa bị hủy.")


class _AttemptsBusy(Exception):
    """Some attempts stayed locked while extending the room; the transaction is retried."""


@dataclass
class StudentStatus:
    student_id: int
    full_name: str
    state: str
    attempt_id: int | None
    attempt_no: int | None
    answered: int
    current_item: str | None
    started_at: datetime | None
    deadline_at: datetime | None
    last_seen_at: datetime | None
    seconds_since_seen: int | None
    submitted_at: datetime | None
    score: Any
    max_score: Any
    away_count: int
    away_ms: int
    fullscreen_exit_count: int
    offline_count: int
    extra_attempt_reason: str | None
    homework_due_at: datetime | None = None
    class_id: int | None = None
    class_name: str | None = None
    receipt_code: str | None = None
    content_digest: str | None = None
    # "ok" / "warning" / "flagged" kèm lý do tiếng Việt (domain/integrity.py). Chỉ để cô xem lại, không tự trừ điểm.
    integrity: str = OK
    integrity_reasons: list[str] = field(default_factory=list)


@dataclass
class ExamOverview:
    students: list[StudentStatus]
    totals: dict[str, int]
    exam: ExamMonitorInfo | None = None


class MonitorService:
    def __init__(self, repo: MonitorRepository, now_fn: Callable[[], datetime] = center_local_now) -> None:
        self.repo = repo
        self.now_fn = now_fn

    def event_log(self, exam_id, teacher_id, attempt_id, before):
        from app.modules.exams.domain.monitor import ALLOWED_EVENT_TYPES

        with self.repo.db.begin():
            if not self.repo.owns_attempt(attempt_id, teacher_id, exam_id):
                raise ExamNotFound("Không tìm thấy lượt thi.")
            rows = self.repo.attempt_events(attempt_id, ALLOWED_EVENT_TYPES, before)
            return {"items": [dict(row._mapping) for row in rows[:50]],
                    "before": rows[49].id if len(rows) > 50 else None}

    def find_addable_students(self, exam_id: int, teacher_id: int, query: str) -> list[AddableStudent]:
        with self.repo.db.begin():
            exam = self.repo.get_owned_exam(exam_id, teacher_id)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            require_started_room(exam, self.now_fn())
            query = query.strip()
            if len(query) < 2:
                return []
            return [
                AddableStudent(student_id=row.student_id, full_name=row.full_name, grade=row.grade,
                               phone_last_four=row.phone_number[-4:])
                for row in self.repo.find_addable_students(exam_id, query)
            ]

    def overview(self, exam_id: int, teacher_id: int) -> ExamOverview:
        exam = self.repo.monitored_exam(exam_id, teacher_id)
        if exam is None:
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        now = self.now_fn()
        info = None
        if exam.status != "draft":
            class_ids = self.repo.monitored_classes(exam, teacher_id)
            names = self.repo.list_class_names(set(class_ids))
            info = ExamMonitorInfo(
                read_only=exam.created_by != teacher_id or (
                    self.repo.assistant is not None and self.repo.get_owned_exam(exam_id, teacher_id) is None
                ),
                version=exam.version, kind=exam.kind,
                homework_week=exam.homework_week, homework_mode=exam.homework_mode,
                title=exam.title, state=_exam_state(exam.status, exam.opens_at, exam.closes_at, now),
                opens_at=exam.opens_at, closes_at=exam.closes_at, duration_minutes=exam.duration_minutes,
                class_names=[names.get(key, f"Lớp #{key}") for key in class_ids],
                description=exam.description, show_correct_answers=exam.show_correct_answers, paper_id=exam.paper_id,
                results_visible_at=exam.results_visible_at,
                results_scheduled_at=exam.results_scheduled_at,
            )
        students: list[StudentStatus] = []
        for row in self.repo.list_participants_with_latest_attempt(exam_id, scoped=self.repo.assistant is not None):
            state = classify(status=row.status, last_seen_at=row.last_seen_at, now=now)
            seen = max(0, int((now - row.last_seen_at).total_seconds())) if row.last_seen_at else None
            counters = {
                "away_count": row.away_count or 0, "away_ms": row.away_ms or 0,
                "fullscreen_exit_count": row.fullscreen_exit_count or 0, "offline_count": row.offline_count or 0,
            }
            integrity = assess(**counters)
            students.append(
                StudentStatus(
                    student_id=row.student_id, full_name=row.full_name, class_id=row.class_id, class_name=row.class_name,
                    state=state, attempt_id=row.attempt_id,
                    attempt_no=row.attempt_no, answered=answered_count(row.answers), current_item=row.current_item,
                    started_at=row.started_at, deadline_at=row.deadline_at, last_seen_at=row.last_seen_at,
                    homework_due_at=row.homework_due_at,
                    seconds_since_seen=seen, submitted_at=row.submitted_at, score=row.score, max_score=row.max_score,
                    **counters, extra_attempt_reason=row.grant_reason, receipt_code=row.receipt_code,
                    content_digest=row.content_digest, integrity=integrity.status,
                    integrity_reasons=integrity.reasons,
                )
            )
        totals = dict(Counter(s.state for s in students))
        totals["total"] = len(students)
        totals["flagged"] = sum(s.integrity == FLAGGED for s in students)
        self.repo.db.rollback()
        return ExamOverview(students=students, totals=totals, exam=info)

    def list_exams(self, teacher_id: int) -> list[TeacherExamItem]:
        rows = self.repo.list_exams(teacher_id)
        by_exam = {row.id: self.repo.monitored_classes(row, teacher_id) for row in rows}
        class_ids = {cid for ids in by_exam.values() for cid in ids}
        class_names = self.repo.list_class_names(class_ids)
        self.repo.db.rollback()
        now = self.now_fn()
        items = []
        for row in rows:
            items.append(TeacherExamItem(
                exam_id=row.id, title=row.title, kind=row.kind, status=row.status,
                homework_week=row.homework_week, homework_mode=row.homework_mode,
                state=_exam_state(row.status, row.opens_at, row.closes_at, now), opens_at=row.opens_at,
                closes_at=row.closes_at, duration_minutes=row.duration_minutes, results_visible_at=row.results_visible_at,
                participants=row.participants, started=row.started, finished=row.finished,
                submitted_students=row.submitted_students,
                class_ids=by_exam[row.id],
                class_names=[class_names.get(class_id, f"Lớp #{class_id}") for class_id in
                             by_exam[row.id]],
            ))
        return items

    def results(self, exam_id: int, teacher_id: int) -> list[ExamResultRow]:
        exam = self.repo.get_owned_exam(exam_id, teacher_id)
        if exam is None or exam.status == "draft":
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        rows = [ExamResultRow(**row._mapping) for row in self.repo.list_submitted_results(exam_id)]
        self.repo.db.rollback()
        return rows

    def result_export_rows(self, exam_id: int, teacher_id: int) -> list[ExamResultExportRow]:
        exam = self.repo.get_owned_exam(exam_id, teacher_id)
        if exam is None or exam.status == "draft":
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        rows = [ExamResultExportRow(**row._mapping) for row in self.repo.list_result_export_rows(exam_id)]
        self.repo.db.rollback()
        return rows

    def review_result(self, exam_id: int, attempt_id: int, teacher_id: int) -> ExamResultReview:
        row = self.repo.get_submitted_attempt(exam_id, attempt_id, teacher_id)
        if row is None:
            raise ExamNotFound("Không tìm thấy bài đã nộp.")
        attempt = row.ExamAttempt
        paper = build_exam_paper(row, attempt.shuffle_seed, attempt.shuffle_version)
        correct = {key: value["correct"] for key, value in (row.answer_key or {}).items()}
        answers = attempt.answers or {}
        result = ExamResultReview(
            attempt_no=attempt.attempt_no, full_name=row.full_name, submitted_at=attempt.submitted_at,
            score=attempt.score, max_score=attempt.max_score, paper=paper, source_file_id=row.source_file_id,
            answers=answers, correct_answers=correct, short_answer_matches={
                question["id"]: short_matches(answers[question["id"]], correct[question["id"]])
                for section in paper["sections"] for question in section["questions"]
                if question["type"] == "short_answer" and question["id"] in answers and question["id"] in correct
            },
        )
        self.repo.db.rollback()
        return result

    def late_submissions(self, exam_id: int, teacher_id: int) -> list[LateSubmissionItem]:
        if self.repo.get_owned_exam(exam_id, teacher_id) is None:
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        rows = self.repo.list_late_submissions(exam_id)
        self.repo.db.rollback()
        return [
            LateSubmissionItem(
                late_id=row.id, attempt_id=row.attempt_id, student_id=row.student_id, received_at=row.received_at,
                reason=row.reason, decision=row.decision, receipt_code=row.receipt_code, attempt_no=row.attempt_no,
                in_progress=row.status == "in_progress", official_count=answered_count(row.official),
                late_count=answered_count(row.late), official_digest=content_digest(row.official),
                changed_count=sum(row.official.get(k) != row.late.get(k) for k in row.official.keys() | row.late.keys()),
            )
            for row in rows
        ]
