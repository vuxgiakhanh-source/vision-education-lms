"""Dựng lại đề đúng thứ tự của một lượt thi từ cấu trúc đã khóa."""

from app.modules.exams.domain.shuffle import (
    DOCX_SHUFFLE_VERSION,
    ShuffleItem,
    display_labels,
    has_shared_context,
    options_are_shufflable,
    order_section,
)

# Trường của câu hỏi học sinh được thấy. Danh sách cho phép (không phải danh sách cấm) để trường mới thêm vào
# structure sau này, kể cả lỡ chứa đáp án, không tự lộ ra.
_STUDENT_QUESTION_FIELDS = ("id", "number", "type", "options", "statements", "page", "content")


def build_exam_paper(row, shuffle_seed: int | None, shuffle_version: int) -> dict:
    """row cần kind, source_kind, shuffle_questions, title, structure, source_file_id."""
    # Kỳ thi tắt đảo câu thì bỏ qua seed: mọi lượt (kể cả lượt đã có seed) thấy đúng thứ tự trong tệp.
    # None (cô chưa chọn) giữ hành vi mặc định là đảo.
    seed = shuffle_seed if row.shuffle_questions is not False and row.kind == "structured" and row.source_kind == "docx" and (
        shuffle_version == DOCX_SHUFFLE_VERSION
    ) else None
    sections = []
    for index, section in enumerate((row.structure or {}).get("sections", []), start=1):
        title = section.get("title", "")
        questions = [{key: q[key] for key in _STUDENT_QUESTION_FIELDS if key in q} for q in section.get("questions", [])]
        if seed is not None:
            questions = _shuffle_docx_section(seed, str(index), title, questions)
        sections.append({"title": title, "questions": questions})
    paper = {"kind": row.kind, "title": row.title, "sections": sections, "has_file": row.source_file_id is not None}
    if getattr(row, "page_view", False) and row.source_kind == "docx" and row.shuffle_questions is False:
        paper["page_view"] = True
    return paper


def _docx_text(content: dict, key: str) -> str:
    edits = content.get("edits") or {}
    if key in edits:
        return edits[key]
    blocks = content.get("stem") if key == "stem" else (content.get("options") or {}).get(key)
    return " ".join(block.get("text", "") for block in blocks or [])


def _shuffle_docx_section(seed: int, section_id: str, title: str, questions: list[dict]) -> list[dict]:
    # Khi nội dung trích có tham chiếu liên câu nhưng chưa có ranh giới nhóm, giữ thứ tự cả phần.
    keep_question_order = has_shared_context(title)
    options_by_question: dict[str, tuple[str, ...]] = {}
    pinned_options: set[str] = set()
    for question in questions:
        content = question.get("content") or {}
        labels = tuple(question.get("options") or ()) if question["type"] == "multiple_choice" else ()
        option_texts = [_docx_text(content, label) for label in labels]
        keep_question_order |= has_shared_context(_docx_text(content, "stem")) or any(map(has_shared_context, option_texts))
        options_by_question[question["id"]] = labels
        if not options_are_shufflable(option_texts):
            pinned_options.add(question["id"])

    # Chỉ tráo trong từng loại câu, kể cả khi một phần có nhiều loại.
    order = list(questions)
    for question_type in ("multiple_choice", "true_false"):
        indexes = [index for index, q in enumerate(questions) if q["type"] == question_type]
        group = [questions[index] for index in indexes]
        by_id = {q["id"]: q for q in group}
        layout = order_section(seed, f"{section_id}:{question_type}", [
            ShuffleItem(qid, options_by_question[qid], keep_question_order, qid in pinned_options) for qid in by_id
        ])
        for index, qid in zip(indexes, layout.question_ids, strict=True):
            question = {**by_id[qid], "number": questions[index]["number"]}
            option_order = layout.option_ids.get(qid)
            if option_order and option_order != question.get("options"):
                question["options"] = option_order
                question["option_labels"] = display_labels(option_order)
            order[index] = question
    return order
