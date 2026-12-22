from app.core.clock import to_center_iso

from .exceptions import BankLabelConflict, BankPaperMissing
from .repository import ExamBankRepository
from .schemas import BankLabels, BankPaper, EditLabels, ExamPaperChoice


class ExamBankService:
    def __init__(self, repository: ExamBankRepository) -> None:
        self.repository = repository

    def list_paper_choices(self, teacher_id: int) -> list[ExamPaperChoice]:
        return [
            ExamPaperChoice(paper_id=paper_id, title=title, labels=labels)
            for paper_id, title, labels in self.repository.list_owned_choices(teacher_id)
        ]

    def classify(self, owner: int, paper_id: int, change: EditLabels) -> ExamPaperChoice:
        with self.repository.transaction():
            paper = self.repository.lock_bank_paper(owner, paper_id)
            if not paper:
                raise BankPaperMissing("Đề không còn trong kho.")
            current = BankLabels.model_validate(paper.bank_labels) if paper.bank_labels else None
            if current != change.previous and current != change.labels:
                raise BankLabelConflict("Phân loại đã thay đổi. Đóng và mở lại để xem bản mới.")
            paper.bank_labels = change.labels.model_dump(mode="json") if change.labels else None
            return ExamPaperChoice(paper_id=paper.id, title=paper.title, labels=change.labels)

    def library(self, owner: int) -> list[BankPaper]:
        return [
            BankPaper(paper_id=key, title=title, labels=labels, draft=status == "draft",
                      practiced=practiced, source_kind=source_kind, created_at=to_center_iso(created),
                      uses=[kind for kind, used in (("exam", tested), ("homework", assigned),
                                                    ("practice", opened_for_practice)) if used],
                      question_count=sum(len(section.get("questions", [])) for section in body.get("sections", [])))
            for (key, title, labels, status, created, practiced, source_kind, body,
                 tested, assigned, opened_for_practice) in self.repository.library(owner)
        ]
