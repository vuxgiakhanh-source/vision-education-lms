from collections.abc import Sequence

from sqlalchemy import Row, select
from sqlalchemy.orm import Session

from app.models.exam import Exam
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.practice import PracticeAttempt


class ExamBankRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_owned_choices(self, teacher_id: int) -> Sequence[Row[int, str, dict | None]]:
        """Đề hiện trong Kho của giáo viên. Đề dùng riêng cho một kỳ thi (visibility='private') không hiện ở đây."""
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.title, ExamPaper.bank_labels)
            .where(ExamPaper.created_by == teacher_id, ExamPaper.visibility == "bank")
            .order_by(ExamPaper.title, ExamPaper.id)
        ).all()

    def transaction(self):
        return self.db.begin()

    def lock_bank_paper(self, owner: int, paper_id: int):
        return self.db.scalar(select(ExamPaper).where(
            ExamPaper.id == paper_id, ExamPaper.created_by == owner, ExamPaper.visibility == "bank"
        ).with_for_update())

    def library(self, owner: int):
        practiced = select(PracticeAttempt.id).where(PracticeAttempt.paper_id == ExamPaper.id).exists()
        def published_as(kind):
            return select(Exam.id).where(
                Exam.paper_id == ExamPaper.id, Exam.created_by == owner,
                Exam.status == "published", Exam.kind == kind,
            ).exists()

        query = select(
            ExamPaper.id, ExamPaper.title, ExamPaper.bank_labels, ExamPaper.status,
            ExamPaper.created_at, practiced, ExamSourceFile.kind, ExamPaper.structure,
            published_as("exam"), published_as("homework"),
            (published_as("practice") | practiced | ExamPaper.practice_grade.in_((10, 11, 12))),
        ).outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id).where(ExamPaper.created_by == owner, ExamPaper.visibility == "bank").order_by(ExamPaper.id.desc())
        return self.db.execute(query.execution_options(yield_per=20))
