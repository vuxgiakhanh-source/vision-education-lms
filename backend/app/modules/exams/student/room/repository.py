"""Truy vấn phía học sinh: kỳ thi, đề làm bài và bài đã nộp của chính em."""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, and_, func, select
from sqlalchemy.orm import Session

from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.user import User


class StudentRoomRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def lock_exam_for_answer_review(self, exam_id: int) -> None:
        # Chia sẻ khóa kỳ thi với luồng bổ sung học sinh, trước khi đọc danh sách dự thi.
        self.db.scalar(
            select(Exam.id).where(Exam.id == exam_id, Exam.status == "published", Exam.show_correct_answers.is_(True))
            .with_for_update(read=True)
        )

    def listed_scores(self, student_id: int) -> Sequence[Row]:
        return self.db.execute(
            select(ExamAttempt.id.label("attempt_id"), ExamAttempt.submitted_at,
                   ExamAttempt.score, ExamAttempt.max_score, Exam.title)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id, ExamParticipant.student_id == student_id))
            .where(
                ExamAttempt.student_id == student_id,
                Exam.status == "published",
                ExamAttempt.status.in_(("submitted", "auto_submitted")),
                ExamAttempt.submitted_at.is_not(None),
            )
            .order_by(ExamAttempt.submitted_at, ExamAttempt.id)
        ).all()

    def list_exams(self, student_id: int) -> Sequence[Row]:
        """Kỳ thi đã phát hành mà em có tên, kèm lượt hiện hành (attempt_no lớn nhất) nếu đã vào."""
        latest = (
            select(ExamAttempt.exam_id, func.max(ExamAttempt.attempt_no).label("attempt_no"))
            .where(ExamAttempt.student_id == student_id)
            .group_by(ExamAttempt.exam_id)
            .subquery()
        )
        return self.db.execute(
            select(
                Exam.id, Exam.title, Exam.opens_at, Exam.closes_at, Exam.duration_minutes, Exam.results_visible_at,
                Exam.early_entry,
                ExamAttempt.id.label("attempt_id"), ExamAttempt.status.label("attempt_status"),
                ExamAttempt.deadline_at, ExamAttempt.receipt_code,
            )
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id, ExamParticipant.student_id == student_id))
            .outerjoin(latest, latest.c.exam_id == Exam.id)
            .outerjoin(
                ExamAttempt,
                and_(
                    ExamAttempt.exam_id == Exam.id,
                    ExamAttempt.student_id == student_id,
                    ExamAttempt.attempt_no == latest.c.attempt_no,
                ),
            )
            .where(Exam.status == "published")
            .order_by(Exam.opens_at.desc(), Exam.id.desc())
        ).all()

    def get_exam_paper(self, exam_id: int) -> Row | None:
        """Đề của kỳ thi: chỉ cấu trúc phiếu (không đáp án) và tệp nguồn."""
        return self.db.execute(
            select(Exam.id, Exam.title, Exam.closes_at, Exam.show_correct_answers, Exam.shuffle_questions, Exam.page_view,
                   ExamPaper.id.label("paper_id"), ExamPaper.kind, ExamPaper.structure,
                   ExamPaper.source_file_id, ExamPaper.created_by, ExamSourceFile.kind.label("source_kind"))
            .join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(Exam.id == exam_id)
        ).first()

    def get_attempt_exam_id(self, attempt_id: int, student_id: int) -> int | None:
        return self.db.scalar(
            select(ExamAttempt.exam_id).where(ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id)
        )

    def get_active_attempt_deadline(self, attempt_id: int, student_id: int) -> datetime | None:
        return self.db.scalar(
            select(ExamAttempt.deadline_at)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(User, User.id == ExamAttempt.student_id)
            .where(
                ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id,
                ExamAttempt.status == "in_progress", Exam.status == "published", User.is_active.is_(True),
            )
        )

    def get_source_file(self, source_file_id: int) -> Row | None:
        return self.db.execute(
            select(ExamSourceFile.owner_id, ExamSourceFile.storage_path, ExamSourceFile.kind, ExamSourceFile.sha256)
            .where(ExamSourceFile.id == source_file_id)
        ).first()

    def get_review_attempt(self, exam_id: int, student_id: int, attempt_id: int | None) -> ExamAttempt | None:
        query = (
            select(ExamAttempt)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id, ExamParticipant.student_id == student_id))
            .where(Exam.id == exam_id, Exam.status == "published", ExamAttempt.student_id == student_id)
        )
        if attempt_id is not None:
            return self.db.scalar(query.where(ExamAttempt.id == attempt_id))
        return self.db.scalar(query.order_by(ExamAttempt.attempt_no.desc()).limit(1))

    def get_correct_answers(self, paper_id: int) -> dict:
        key = self.db.scalar(select(ExamAnswerKey.key).where(ExamAnswerKey.paper_id == paper_id)) or {}
        return {question_id: entry["correct"] for question_id, entry in key.items()}
