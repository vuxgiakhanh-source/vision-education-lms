from typing import cast

from sqlalchemy import exists, func, select
from sqlalchemy.engine import Row
from sqlalchemy.orm import Session, SessionTransaction

from app.models.exam import Exam
from app.models.exam_grading import ExamGradingKey
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamAnswerKeyRevision, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.material import DocumentFolderTree
from app.modules.exams.teacher.exam_bank.repository import ExamBankRepository


class PaperRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def get_owned_source_kind(self, source_file_id: int, teacher_id: int) -> str | None:
        return self.db.scalar(
            select(ExamSourceFile.kind).where(
                ExamSourceFile.id == source_file_id, ExamSourceFile.owner_id == teacher_id
            )
        )

    def submitted_count(self, exam_id):
        return self.db.scalar(select(func.count()).select_from(ExamAttempt).where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.status.in_(("submitted", "auto_submitted"))))

    def freeze_key(self, exam_id, source):
        self.db.add(ExamGradingKey(exam_id=exam_id, key=source.key, scoring=source.scoring, version=source.version))

    def lock_categories(self):
        return ExamBankRepository(self.db).categories(lock=True)

    def question_folders(self):
        tree = self.db.get(DocumentFolderTree, 1, with_for_update=True)
        return tree.nodes if tree else []

    def get_by_client_key(self, teacher_id: int, client_key: str) -> ExamPaper | None:
        return self.db.scalar(
            select(ExamPaper).where(ExamPaper.created_by == teacher_id, ExamPaper.client_key == client_key)
        )

    def get_owned(self, paper_id: int, teacher_id: int, *, for_update: bool = False) -> ExamPaper | None:
        statement = select(ExamPaper).where(ExamPaper.id == paper_id, ExamPaper.created_by == teacher_id)
        if for_update:
            statement = statement.with_for_update()
        return self.db.scalar(statement.execution_options(populate_existing=True))

    def lock_usable_paper_id(self, paper_id: int, teacher_id: int) -> int | None:
        """Đề của chính giáo viên, khóa chia sẻ đến hết giao dịch của luồng gọi (đề không bị xóa giữa chừng)."""
        return self.db.scalar(
            select(ExamPaper.id)
            .where(ExamPaper.id == paper_id, ExamPaper.created_by == teacher_id)
            .with_for_update(read=True)
        )

    def get_answer_key(self, paper_id: int, *, for_update: bool = False) -> ExamAnswerKey | None:
        statement = select(ExamAnswerKey).where(ExamAnswerKey.paper_id == paper_id)
        if for_update:
            statement = statement.with_for_update()
        return self.db.scalar(statement.execution_options(populate_existing=True))

    def exams_using(self, paper_id: int) -> list[Row]:
        """Kỳ thi đã phát hành hoặc đã hủy dùng đề: trạng thái, giờ mở phòng, đã có lượt làm bài chưa. Kỳ đã hủy vẫn
        tính vì bài làm của nó còn được chấm (quét chốt, nhận bài nộp muộn). Không khóa dòng kỳ thi
        (phát hành khóa kỳ thi rồi mới khóa đề; luồng gọi đã khóa đề trước nên khóa thêm kỳ thi dễ gây deadlock)."""
        has_attempt = exists().where(ExamAttempt.exam_id == Exam.id)
        return list(self.db.execute(
            select(Exam.status, Exam.opens_at, has_attempt.label("has_attempt"))
            .where(Exam.paper_id == paper_id, Exam.status.in_(("published", "cancelled")))
        ).all())

    def add(self, paper: ExamPaper, key: ExamAnswerKey) -> int:
        self.db.add(paper)
        self.db.flush()
        key.paper_id = paper.id
        self.db.add(key)
        self.db.flush()
        return cast(int, paper.id)

    def add_key_revision(self, revision: ExamAnswerKeyRevision) -> None:
        self.db.add(revision)

