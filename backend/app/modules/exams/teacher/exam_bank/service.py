from .repository import ExamBankRepository
from .schemas import ExamPaperChoice


class ExamBankService:
    def __init__(self, repository: ExamBankRepository) -> None:
        self.repository = repository

    def list_paper_choices(self, teacher_id: int) -> list[ExamPaperChoice]:
        return [
            ExamPaperChoice(paper_id=paper_id, title=title)
            for paper_id, title in self.repository.list_owned_choices(teacher_id)
        ]
