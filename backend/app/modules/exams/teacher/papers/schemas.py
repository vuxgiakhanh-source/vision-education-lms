"""Dữ liệu API lưu đề và khóa đáp án.

Đề lưu ở `structure` (không chứa đáp án), đáp án lưu ở bảng riêng `exam_answer_keys`. Mã câu do máy chủ sinh
theo vị trí: "<phần>.<câu>" (ví dụ "2.3" là câu thứ ba của phần thứ hai), cố định suốt đời đề.
"""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints, model_validator

QuestionType = Literal["multiple_choice", "true_false", "short_answer"]
Visibility = Literal["private", "bank"]
OptionLabel = Literal["A", "B", "C", "D", "E", "F"]
StatementLabel = Literal["a", "b", "c", "d"]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]

DEFAULT_OPTIONS: list[str] = ["A", "B", "C", "D"]
DEFAULT_STATEMENTS: list[str] = ["a", "b", "c", "d"]


class PaperContentBlock(BaseModel):
    kind: Literal["text", "formula", "image"]
    text: str
    ref: str
    latex: str
    needs_conversion: bool


class PaperQuestionContent(BaseModel):
    stem: list[PaperContentBlock]
    options: dict[str, list[PaperContentBlock]]
    edits: dict[str, str] = Field(default_factory=dict)


class PaperQuestionIn(BaseModel):
    number: int = Field(gt=0, le=500)
    type: QuestionType
    # Trắc nghiệm: các phương án có trên đề (mặc định A–D). Đúng/sai: các ý (mặc định a–d).
    options: list[OptionLabel] | None = Field(default=None, min_length=2, max_length=6)
    statements: list[StatementLabel] | None = Field(default=None, min_length=1, max_length=4)
    # Vị trí câu trên PDF để học sinh mở đúng trang. Không dùng cho đề dạng câu.
    page: int | None = Field(default=None, gt=0, le=2000)
    top: float | None = Field(default=None, ge=0)
    content: PaperQuestionContent | None = None
    # Đáp án cô đã chọn, có thể để trống và bổ sung sau. Thiếu đáp án thì chưa phát hành được.
    answer: OptionLabel | dict[StatementLabel, bool] | ShortText | list[ShortText] | None = None

    @model_validator(mode="after")
    def check_shape(self):
        if self.type != "multiple_choice" and self.options is not None:
            raise ValueError("Chỉ câu trắc nghiệm có phương án.")
        if self.type != "true_false" and self.statements is not None:
            raise ValueError("Chỉ câu đúng/sai có các ý.")
        for labels in (self.options, self.statements):
            if labels is not None and len(set(labels)) != len(labels):
                raise ValueError("Nhãn phương án hoặc ý bị trùng.")
        return self


class PaperSectionIn(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, max_length=255)] = ""
    questions: list[PaperQuestionIn] = Field(min_length=1, max_length=200)


class CreatePaperRequest(BaseModel):
    client_key: UUID
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    source_file_id: int | None = Field(default=None, gt=0)
    visibility: Visibility = "private"
    sections: list[PaperSectionIn] = Field(min_length=1, max_length=20)

    @model_validator(mode="after")
    def check_size(self):
        if sum(len(s.questions) for s in self.sections) > 300:
            raise ValueError("Đề có quá 300 câu.")
        return self


class UpdatePaperAnswersRequest(BaseModel):
    version: int = Field(gt=0)
    # {mã câu: đáp án}. Câu không có trong bảng giữ nguyên đáp án cũ; null là xóa đáp án câu đó.
    answers: dict[str, OptionLabel | dict[StatementLabel, bool] | ShortText | list[ShortText] | None]


class PaperQuestionOut(BaseModel):
    id: str
    number: int
    type: QuestionType
    options: list[str] | None = None
    statements: list[str] | None = None
    page: int | None = None
    top: float | None = None
    content: PaperQuestionContent | None = None


class PaperSectionOut(BaseModel):
    title: str
    questions: list[PaperQuestionOut]


class PaperResponse(BaseModel):
    paper_id: int
    title: str
    kind: Literal["pdf", "structured"]
    source_file_id: int | None
    visibility: Visibility
    status: Literal["draft", "locked"]
    version: int
    sections: list[PaperSectionOut]
    answers: dict[str, object]
    missing: list[str]


class CreatePaperResponse(BaseModel):
    paper_id: int
    missing: list[str]
