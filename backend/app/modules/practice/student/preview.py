"""Student preview and save use the same rules for accepting an inferred key."""
import re
from uuid import UUID

from pydantic import ValidationError

from app.modules.exams.source_files.exceptions import SourceFileReadError
from app.modules.exams.teacher.imports.schemas import DocxReviewResponse, PdfReviewResponse
from app.modules.exams.teacher.papers.schemas import CreatePaperRequest


def _key(question, labels):
    answer = question.answer
    if not answer or answer.status != "suggested":
        return None
    value = answer.value
    if question.kind == "true_false":
        if isinstance(value, dict) and set(value) == set(labels) == set("abcd"):
            return value
    elif isinstance(value, str):
        if question.kind == "multiple_choice" and value in labels:
            return value
        if question.kind == "short_answer" and 0 < len(value.strip()) <= 50:
            return value.strip()
    return None


def practice_sections(raw: dict, kind: str, *, for_save: bool = False) -> list[dict]:
    word = kind == "docx"
    review = (DocxReviewResponse if word else PdfReviewResponse).model_validate(raw)
    sections = []
    for section in review.sections:
        questions = []
        for q in section.questions:
            alphabet = {"multiple_choice": "ABCDEF" if word else "ABCD", "true_false": "abcd"}.get(q.kind, "")
            labels = [c for c in alphabet if not word or c in q.options]
            key = _key(q, labels)
            item = {"number": q.number, "type": q.kind}
            if word:
                item["content"] = {
                    "stem": [b.model_dump() for b in q.stem],
                    "options": {c: [b.model_dump() for b in q.options[c]] for c in labels},
                }
            elif for_save:
                item.update(page=q.page, top=q.top)
            else:
                # PDF extraction only supplies the beginning of each question.
                text = " ".join(b.text for b in q.stem)
                item["excerpt"] = re.split(r"(?i)\b(?:lời giải|hướng dẫn giải|đáp án\s*[:：]|chọn\s+[A-F]\b)", text)[0]
            if for_save:
                item["answer"] = key
                if q.kind == "multiple_choice":
                    item["options"] = labels
                elif q.kind == "true_false":
                    item["statements"] = labels
            else:
                item["has_answer"] = key is not None
            questions.append(item)
        if questions:
            sections.append({"exam": section.exam, "questions": questions})
    return sections


def imported_paper(raw: dict, kind: str, source_id: int, exam: int, title: str, client_key: UUID):
    sections = [
        {"title": f"Phần {i}", "questions": section["questions"]}
        for i, section in enumerate(
            (s for s in practice_sections(raw, kind, for_save=True) if s["exam"] == exam), 1
        )
    ]
    try:
        return CreatePaperRequest(
            source_file_id=source_id, client_key=client_key, visibility="bank", title=title, sections=sections,
        )
    except ValidationError as exc:
        raise SourceFileReadError("Chưa đọc đủ cấu trúc đề. Hãy kiểm tra lại tệp.") from exc
