from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.modules.exams.source_files.repository import ExamSourceKind

from .readers.model import QuestionKind


class ExamSourceUploadResponse(BaseModel):
    source_file_id: int
    kind: ExamSourceKind


class ExamSourceInfo(ExamSourceUploadResponse):
    original_name: str
    size_bytes: int


class PdfReviewFlag(BaseModel):
    code: str
    message: str
    severity: Literal["error", "info"] = "info"


class PdfReviewText(BaseModel):
    text: str


class ReviewAnswer(BaseModel):
    """Đáp án gợi ý bộ đọc tìm được (dấu tô màu, lời giải, bảng đáp án). Luôn là gợi ý: cô xác nhận ở màn duyệt."""

    status: Literal["suggested", "conflict", "missing"]
    value: str | dict[str, bool] | None
    sources: list[str] = []
    note: str = ""


class PdfReviewQuestion(BaseModel):
    number: int
    kind: QuestionKind
    page: int
    top: float
    stem: list[PdfReviewText]
    flags: list[PdfReviewFlag]
    answer: ReviewAnswer | None = None


class PdfReviewSection(BaseModel):
    title: str
    kind: QuestionKind
    exam: int = 1  # tệp gộp nhiều đề: phần thuộc đề thứ mấy (đếm từ 1)
    questions: list[PdfReviewQuestion]


class PdfReviewResponse(BaseModel):
    sections: list[PdfReviewSection]
    flags: list[PdfReviewFlag]


class DocxReviewBlock(BaseModel):
    kind: Literal["text", "formula", "image", "table"]
    text: str
    ref: str
    latex: str
    needs_conversion: bool
    rows: list[list[list["DocxReviewBlock"]]] | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="before")
    @classmethod
    def prefer_original_for_unverified_formula(cls, value):
        if isinstance(value, dict) and value.get("latex_unverified"):
            return {**value, "latex": ""}
        return value


class DocxReviewAnswer(BaseModel):
    status: Literal["suggested", "conflict", "missing"]
    value: str | dict[str, bool] | None


class DocxReviewQuestion(BaseModel):
    import_tags: dict[str, str] | None = None
    number: int
    kind: QuestionKind
    stem: list[DocxReviewBlock]
    options: dict[str, list[DocxReviewBlock]]
    answer: DocxReviewAnswer
    flags: list[PdfReviewFlag]
    # Tệp có lời giải cho câu này (kể cả lời giải tự luận không ghi "Chọn ..."). Chỉ báo có hay không, không gửi
    # nội dung lời giải. Dùng để cảnh báo cô khi học sinh có thể xem nguyên trang.
    has_solution: bool = False

    @model_validator(mode="before")
    @classmethod
    def detect_solution(cls, value):
        if isinstance(value, dict) and "has_solution" not in value:
            found = value.get("solution_text") or value.get("solution_choice") or value.get("solution_statements")
            return {**value, "has_solution": bool(found)}
        return value


class DocxReviewSection(BaseModel):
    title: str
    exam: int = 1
    questions: list[DocxReviewQuestion]
    flags: list[PdfReviewFlag] = Field(default_factory=list)


class DocxReviewResponse(BaseModel):
    sections: list[DocxReviewSection]
    flags: list[PdfReviewFlag]
    exam_code: str | None = None
