"""Truy vấn phía học sinh: danh sách kỳ thi của em, đề để làm bài, tệp đề gốc.

Không bao giờ đọc exam_answer_keys: API học sinh không được chạm vào đáp án.
"""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, and_, func, select
from sqlalchemy.orm import Session

from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamSourceFile


class StudentRoomRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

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
            select(Exam.id, Exam.title, Exam.results_visible_at, ExamPaper.kind, ExamPaper.structure,
                   ExamPaper.source_file_id, ExamPaper.created_by)
            .join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .where(Exam.id == exam_id)
        ).first()

    def get_attempt_exam_id(self, attempt_id: int, student_id: int) -> int | None:
        return self.db.scalar(
            select(ExamAttempt.exam_id).where(ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id)
        )

    def get_source_file(self, source_file_id: int) -> Row | None:
        return self.db.execute(
            select(ExamSourceFile.owner_id, ExamSourceFile.storage_path, ExamSourceFile.kind)
            .where(ExamSourceFile.id == source_file_id)
        ).first()

    def get_results_visible_at(self, attempt_id: int) -> datetime | None:
        return self.db.scalar(
            select(Exam.results_visible_at).join(ExamAttempt, ExamAttempt.exam_id == Exam.id).where(ExamAttempt.id == attempt_id)
        )
