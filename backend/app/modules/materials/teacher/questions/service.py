from .exceptions import QuestionConflict
from .repository import QuestionRepository
from .schemas import Question, SavedQuestion


class QuestionService:
    def __init__(self, repo: QuestionRepository):
        self.repo = repo

    def questions(self, owner):
        return [SavedQuestion.model_validate(q) for q in self.repo.questions(owner)]

    def save(self, owner: int, question_id: str, question: Question):
        values = question.model_dump()
        values["version"] += 1
        saved = SavedQuestion(id=question_id, **values)
        if not self.repo.write(owner, question_id, question.version, values):
            # Có thể máy chủ đã commit nhưng phản hồi bị mất trên đường về.
            current = self.repo.owned_question(owner, question_id)
            if current is None or SavedQuestion.model_validate(current) != saved:
                raise QuestionConflict("Câu hỏi đã thay đổi. Mở lại bản mới trước khi lưu.")
        return saved
