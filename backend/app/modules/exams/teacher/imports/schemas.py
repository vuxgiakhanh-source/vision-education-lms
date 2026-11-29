from typing import Literal

from pydantic import BaseModel

from .readers.model import QuestionKind


ExamSourceKind = Literal["pdf", "docx"]


class ExamSourceUploadResponse(BaseModel):
    source_file_id: int
    kind: ExamSourceKind


class ExamSourceInfo(ExamSourceUploadResponse):
    original_name: str
    size_bytes: int


class PdfReviewFlag(BaseModel):
    code: str
    message: str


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
    kind: Literal["text", "formula", "image"]
    text: str
    ref: str
    latex: str
    needs_conversion: bool


class DocxReviewAnswer(BaseModel):
    status: Literal["suggested", "conflict", "missing"]
    value: str | dict[str, bool] | None


class DocxReviewQuestion(BaseModel):
    number: int
    kind: QuestionKind
    stem: list[DocxReviewBlock]
    options: dict[str, list[DocxReviewBlock]]
    answer: DocxReviewAnswer
    flags: list[PdfReviewFlag]


class DocxReviewSection(BaseModel):
    title: str
    exam: int = 1
    questions: list[DocxReviewQuestion]


class DocxReviewResponse(BaseModel):
    sections: list[DocxReviewSection]
    flags: list[PdfReviewFlag]
