"""Student preview and save use the same rules for accepting an inferred key."""
import re
import unicodedata
from uuid import UUID

from pydantic import ValidationError

from app.modules.exams.domain.question_edits import asset_tokens, edit_plain_text, used_tokens
from app.modules.exams.source_files.exceptions import SourceFileReadError
from app.modules.exams.teacher.imports.schemas import (
    DocxReviewResponse,
    PdfReviewResponse,
)
from app.modules.exams.teacher.papers.schemas import CreatePaperRequest


class WordCatalog:
    levels = {"1": "Nhận biết", "2": "Thông hiểu", "3": "Vận dụng", "4": "Vận dụng cao"}

    def __init__(self, nodes, categories):
        self.categories = categories
        self.lessons = {}
        folders = {n["id"]: n for n in nodes if n["kind"] == "folder"}
        types = {}
        for node in nodes:
            if node["kind"] == "type":
                types.setdefault(node["parent"], {})[node["id"]] = node["name"]
        for code, lesson in folders.items():
            chapter = folders.get(lesson["parent"])
            if chapter and chapter["parent"] in ("10", "11", "12"):
                path = [f"Khối {chapter['parent']}", chapter["name"], lesson["name"]]
                self.lessons[code] = (path, types.get(code, {}))

    def prompt(self):
        lines = [
            "Chuẩn bị tệp DOCX để em tự luyện. Giữ nguyên đề, số câu, phương án, hình, công thức và thứ tự.",
            "Giải từng câu để xác định đáp án. Không ghi cách giải, không tô đáp án trong đề.",
            "Sau các phương án của từng câu, dùng đoạn riêng theo đúng mẫu tương ứng, thay bằng kết quả thực tế.",
            "Trắc nghiệm dùng hai đoạn liên tiếp «Lời giải» và «Chọn B».",
            "Đúng/Sai dùng «Lời giải: a) Đúng, b) Sai, c) Đúng, d) Sai.»",
            "Trả lời ngắn dùng «Đáp án: 12» (chỉ ghi kết quả, tối đa 50 ký tự).",
            "Nếu chưa chắc thì bỏ dòng đáp án. Không đoán. Không đưa dấu « » vào file.",
            "Gắn đúng một thẻ ngay sau số câu như Câu 1. [[LMS:MÃ_BÀI|MÃ_DẠNG|2]] Nội dung.",
            "Riêng câu đầu tiên của mỗi đề, thêm hai mục vào cùng thẻ để phân loại toàn đề.",
            "Ví dụ [[LMS:MÃ_BÀI|MÃ_DẠNG|2|12|Tổng ôn]]. Hai mục cuối là khối 10, 11 hoặc 12 và loại đề.",
            "Dựa trên toàn đề. Nếu chưa rõ khối hoặc loại đề, dùng dấu - tại mục đó.",
            "Chỉ chọn loại đề trong danh sách sau. " + ", ".join(self.categories),
            "Chỉ dùng mã trong danh mục, dạng thuộc đúng bài. Thay mục chưa rõ bằng dấu -.",
            "Mức độ 1 Nhận biết, 2 Thông hiểu, 3 Vận dụng, 4 Vận dụng cao.",
            "Trả lại file DOCX. Danh mục bài và dạng của cô",
        ]
        for code, entry in self.lessons.items():
            if entry:
                path, types = entry
                lines.append(" / ".join(path) + " · Mã bài " + code)
                lines.extend(f"  {name} · Mã dạng {key}" for key, name in types.items())
        return "\n".join(lines)

    def paper_labels(self, fields):
        fields = fields or {}
        grade = fields.get("grade")
        category = fields.get("category")
        return {
            "grade": int(grade) if grade in ("10", "11", "12") else None,
            "category": next((name for name in self.categories if name.casefold() == (category or "").casefold()), None),
        }

    def classify(self, q):
        fields = q.import_tags
        if not fields:
            invalid = any(flag.code == "invalid_import_tag" for flag in q.flags)
            return [], ["Sai cú pháp thẻ LMS" if invalid else "Thiếu thẻ LMS"], None, None
        code, kind = fields.get("knowledge"), fields.get("type")
        level = self.levels.get(fields.get("level"))
        entry = self.lessons.get(code)
        labels, issues, tags = [], [], None
        if entry:
            path, types = entry
            labels.extend(path)
            tags = {"knowledge_id": code, "type_id": None}
            if kind in types:
                labels.append(types[kind])
                tags["type_id"] = kind
            elif kind and kind != "-":
                issues.append("Dạng không thuộc bài này")
            elif types:
                issues.append("Thiếu mã dạng")
        else:
            issues.append("Thiếu mã bài" if not code or code == "-" else "Không xác định được bài và dạng")
        if level:
            labels.append(level)
        else:
            issues.append("Thiếu hoặc sai mức độ")
        return labels, issues, tags, level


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


def practice_sections(raw: dict, kind: str, *, for_save: bool = False, catalog: WordCatalog | None = None) -> list[dict]:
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
                if catalog:
                    names, issues, tags, level = catalog.classify(q)
                    if for_save:
                        item["_tags"], item["_level"] = tags, level
                    else:
                        item["classification"] = {"labels": names, "issues": issues}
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
            output = {"exam": section.exam, "questions": questions}
            if word and catalog and not for_save and not any(s["exam"] == section.exam for s in sections):
                output["paper_labels"] = catalog.paper_labels(section.questions[0].import_tags)
            sections.append(output)
    return sections


def _apply_edits(sections: list[dict], edits: dict[str, dict[str, str]]) -> None:
    """Gắn chữ học sinh sửa vào `content.edits`. Chỉ sửa chữ của thân câu và phương án có trên đề; đáp án và tệp
    gốc giữ nguyên. Mốc [[hình 1]]... phải trỏ tới khối có thật của chính phần đó."""
    for qid, fields in edits.items():
        part, number = (int(n) for n in qid.split("."))
        if part > len(sections) or number > len(sections[part - 1]["questions"]):
            raise SourceFileReadError(f"Không tìm thấy câu {qid} để lưu phần sửa.")
        content = sections[part - 1]["questions"][number - 1].get("content")
        if content is None:
            raise SourceFileReadError("Đề PDF chưa sửa được chữ.")
        clean = {}
        for key, text in fields.items():
            blocks = content["stem"] if key == "stem" else content["options"].get(key)
            if blocks is None:
                raise SourceFileReadError(f"Câu {qid} không có phương án {key}.")
            text = unicodedata.normalize("NFC", text).strip()
            tokens = used_tokens(text)
            if not edit_plain_text(text) and not tokens:
                raise SourceFileReadError(f"Nội dung câu {qid} đang để trống.")
            if not tokens <= set(filter(None, asset_tokens(blocks))):
                raise SourceFileReadError(f"Câu {qid} có mốc hình, bảng hoặc công thức không có trong đề.")
            clean[key] = text
        if clean:
            content["edits"] = clean


def imported_paper(raw: dict, kind: str, source_id: int, exam: int, title: str, client_key: UUID, *, catalog=None,
                   edits: dict[str, dict[str, str]] | None = None):
    sections = [
        {"title": f"Phần {i}", "questions": section["questions"]}
        for i, section in enumerate(
            (s for s in practice_sections(raw, kind, for_save=True, catalog=catalog) if s["exam"] == exam), 1
        )
    ]
    tags, levels = {}, {}
    for i, section in enumerate(sections, 1):
        for j, question in enumerate(section["questions"], 1):
            if entry := question.pop("_tags", None):
                tags[f"{i}.{j}"] = entry
            if level := question.pop("_level", None):
                levels[f"{i}.{j}"] = level
    _apply_edits(sections, edits or {})
    try:
        return CreatePaperRequest(
            question_levels=levels, question_classification=tags,
            source_file_id=source_id, client_key=client_key, visibility="bank", title=title, sections=sections,
        )
    except ValidationError as exc:
        raise SourceFileReadError("Chưa đọc đủ cấu trúc đề. Hãy kiểm tra lại tệp.") from exc
