import re

from app.modules.exams.teacher.papers.schemas import (
    CreatePaperRequest,
    CreatePaperResponse,
)

from .exceptions import QuestionConflict
from .repository import QuestionRepository
from .schemas import Question, SavedQuestion


def _content_blocks(text):
    blocks = []
    for index, part in enumerate(re.split(r"\$([^$]+)\$", text)):
        if part:
            blocks.append({"kind": "formula" if index % 2 else "text",
                           "text": "" if index % 2 else part, "latex": part if index % 2 else "",
                           "ref": "", "needs_conversion": False})
    return blocks


def _paper_question(question, number):
    options = question.options or {}
    return {
        "number": number,
        "type": question.kind,
        "options": sorted(options) if question.kind == "multiple_choice" else None,
        "statements": sorted(options) if question.kind == "true_false" else None,
        "answer": {key: value == "1" for key, value in zip("abcd", question.answer)}
                  if question.kind == "true_false" else question.answer,
        "content": {"stem": _content_blocks(question.content),
                    "options": {key: _content_blocks(text) for key, text in options.items()}},
    }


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
        if len(set(ids)) != len(ids):
            raise QuestionConflict("Mỗi câu chỉ được xuất hiện một lần trong đề.")
        if len(selected) != len(ids) or any(selected[str(q.id)].version != q.version for q in request.questions):
            raise QuestionConflict("Câu hỏi đã thay đổi, bị xóa hoặc không thuộc Kho của cô.")
        ordered = [selected[question_id] for question_id in ids]
        problems = []
        for position, question in enumerate(ordered, start=1):
            content = " ".join(question.content.split())
            snippet = content if len(content) <= 90 else content[:89] + "…"
            label = f"Câu {position} · {snippet}"
            if not question.answer:
                problems.append(f"{label} · Chưa có đáp án.")
            elif question.kind == "true_false" and "-" in question.answer:
                problems.append(f"{label} · Chưa chọn Đúng hoặc Sai cho đủ bốn ý.")
            elif question.kind == "short_answer" and len(question.answer) > 50:
                problems.append(f"{label} · Đáp án dài {len(question.answer)} ký tự.")
        if problems:
            raise QuestionConflict("\n".join(["Chưa thể ghép đề. Kiểm tra đáp án các câu bên dưới.", *problems]))
        paper = CreatePaperRequest.model_validate({
            "client_key": request.client_key, "title": request.title, "visibility": "bank",
            "sections": [{"title": "Câu hỏi", "questions": [
                _paper_question(question, number)
                for number, question in enumerate(ordered, start=1)
            ]}],
        })
        # Resolve folder assignments and recheck question versions inside the paper/key transaction.
        def bank_tags():
            tree, assignments = self.repo.locked_tree(owner)
            if request.folder_version is not None and request.folder_version != (tree.version if tree else 0):
                raise QuestionConflict("Cây kiến thức đã thay đổi. Hãy chọn lại câu theo phân loại mới.")
            current = self.repo.selected(owner, ids, lock=True)
            if len(current) != len(ids) or any(row.version != selected[row.id].version for row in current):
                raise QuestionConflict("Câu hỏi đã thay đổi. Hãy kiểm tra lại lựa chọn.")
            if not tree:
                return {}
            nodes = {node["id"]: node for node in tree.nodes}
            tags = {}
            for index, q in enumerate(ordered, 1):
                node = nodes.get(assignments.get(q.id))
                if not node:
                    continue
                if node["kind"] == "folder" and node["parent"] == q.grade:
                    tags[f"1.{index}"] = {"chapter_id": node["id"]}
                    continue
                exercise = node if node["kind"] == "type" else None
                lesson = nodes.get(node["parent"]) if exercise else node
                chapter = nodes.get(lesson["parent"]) if lesson else None
                if chapter and chapter["parent"] == q.grade and chapter["kind"] == lesson["kind"] == "folder":
                    tags[f"1.{index}"] = {"knowledge_id": lesson["id"], "type_id": exercise and exercise["id"]}
            return tags

        paper_id, missing = papers.create(owner, paper, bank_tags=bank_tags, question_topics={
            f"1.{number}": question.topic[:100] for number, question in enumerate(ordered, start=1)
        }, question_difficulties={
            f"1.{number}": question.level for number, question in enumerate(ordered, start=1)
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
