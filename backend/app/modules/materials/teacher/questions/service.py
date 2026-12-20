from .exceptions import QuestionConflict
from .repository import QuestionRepository
from .schemas import Question, SavedQuestion
from app.modules.exams.teacher.papers.schemas import CreatePaperRequest, CreatePaperResponse


class QuestionService:
    def __init__(self, repo: QuestionRepository):
        self.repo = repo

    def questions(self, owner):
        return [SavedQuestion.model_validate(q) for q in self.repo.questions(owner)]

    def delete(self, owner, question_id, version):
        if not self.repo.delete_version(owner, question_id, version):
            raise QuestionConflict("Câu hỏi đã thay đổi hoặc không còn trong Kho của cô.")

    def create_paper(self, owner, request, papers):
        ids = [str(question.id) for question in request.questions]
        with self.repo.db.begin():
            old = papers.repository.get_by_client_key(owner, str(request.client_key))
            if old is not None:
                return CreatePaperResponse(paper_id=old.id, missing=[])
            selected = {row.id: SavedQuestion.model_validate(row) for row in self.repo.selected(owner, ids)}
        if len(selected) != len(ids) or any(selected[str(q.id)].version != q.version for q in request.questions):
            raise QuestionConflict("Câu hỏi đã thay đổi, bị xóa hoặc không thuộc Kho của cô.")
        if any(not question.answer or len(question.answer) > 50 for question in selected.values()):
            raise QuestionConflict("Mỗi câu cần một đáp án ngắn từ 1 đến 50 ký tự trước khi đưa vào đề.")
        ordered = [selected[question_id] for question_id in ids]
        paper = CreatePaperRequest.model_validate({
            "client_key": request.client_key, "title": request.title, "visibility": "bank",
            "sections": [{"title": "Trả lời ngắn", "questions": [
                {"number": number, "type": "short_answer", "answer": question.answer,
                 "content": {"stem": [{"kind": "text", "text": question.content, "latex": "",
                                       "ref": "", "needs_conversion": False}], "options": {}}}
                for number, question in enumerate(ordered, start=1)
            ]}],
        })
        paper_id, missing = papers.create(owner, paper, question_topics={
            f"1.{number}": question.topic[:100] for number, question in enumerate(ordered, start=1)
        })
        return CreatePaperResponse(paper_id=paper_id, missing=missing)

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
