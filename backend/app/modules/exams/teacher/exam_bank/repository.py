from collections.abc import Sequence

from sqlalchemy import Row, select
from sqlalchemy.orm import Session

from app.models.exam_paper import ExamPaper


class ExamBankRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def list_owned_choices(self, teacher_id: int) -> Sequence[Row[int, str]]:
        """Đề hiện trong Kho của giáo viên. Đề dùng riêng cho một kỳ thi (visibility='private') không hiện ở đây."""
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.title)
            .where(ExamPaper.created_by == teacher_id, ExamPaper.visibility == "bank")
            .order_by(ExamPaper.title, ExamPaper.id)
        ).all()
