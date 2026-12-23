"""Dữ liệu API lưu đề và khóa đáp án.

Đề lưu ở `structure` (không chứa đáp án), đáp án lưu ở bảng riêng `exam_answer_keys`. Mã câu do máy chủ sinh
theo vị trí: "<phần>.<câu>" (ví dụ "2.3" là câu thứ ba của phần thứ hai), cố định suốt đời đề.
"""

from decimal import Decimal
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
    kind: Literal["text", "formula", "image", "table"]
    text: str
    ref: str
    latex: str
    needs_conversion: bool
    rows: list[list[list["PaperContentBlock"]]] | None = Field(default=None, exclude_if=lambda value: value is None)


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


class TrueFalseScoring(BaseModel):
    # "thpt": câu 4 ý theo bậc thang THPT cố định, câu khác 4 ý chia đều theo ý; "equal": mọi câu chia đều theo ý.
    # Không nhận bậc thang tự đặt: khóa `ladders` của bản giao diện cũ bị bỏ qua.
    mode: Literal["thpt", "equal"]


class ScoringSection(BaseModel):
    points: Decimal
    # {mã câu: trọng số}, có đủ mọi câu của phần. Mọi câu trong phần bằng nhau: khi lưu, giá trị được thay bằng "1".
    weights: dict[str, Decimal] = Field(max_length=200)
    true_false: TrueFalseScoring | None = None


class PaperScoring(BaseModel):
    """Thang điểm cô tự đặt, phần theo thứ tự trong đề. Điều kiện hợp lệ ở domain/scoring.py."""

    total: Decimal
    sections: list[ScoringSection] = Field(min_length=1, max_length=20)


QuestionLevel = Literal["Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"]


FolderId = Annotated[str, Field(pattern=r"^f-[a-f0-9-]{36}$")]


class QuestionClassification(BaseModel):
    knowledge_id: FolderId
    type_id: FolderId | None = None


class CreatePaperRequest(BaseModel):
    question_classification: dict[str, QuestionClassification] = Field(default_factory=dict, max_length=300)
    question_levels: dict[str, QuestionLevel] = Field(default_factory=dict, max_length=300)

    client_key: UUID
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
    source_file_id: int | None = Field(default=None, gt=0)
    visibility: Visibility = "private"
    sections: list[PaperSectionIn] = Field(min_length=1, max_length=20)
    # Bỏ trống thì chấm theo thang mặc định (DEFAULT_SCORING), cô đổi sau được.
    scoring: PaperScoring | None = None

    @model_validator(mode="after")
    def check_size(self):
        if sum(len(s.questions) for s in self.sections) > 300:
            raise ValueError("Đề có quá 300 câu.")
        return self


class UpdatePaperAnswersRequest(BaseModel):
    model_config = {"extra": "forbid"}
    scope: Literal["bank"] | None = None
    version: int = Field(gt=0)
    # {mã câu: đáp án}. Câu không có trong bảng giữ nguyên đáp án cũ; null là xóa đáp án câu đó.
    answers: dict[str, OptionLabel | dict[StatementLabel, bool] | ShortText | list[ShortText] | None]


class UpdateExamAnswersRequest(BaseModel):
    model_config = {"extra": "forbid"}
    version: int = Field(gt=0)
    confirm_released: bool = False
    answers: dict[str, OptionLabel | dict[StatementLabel, bool] | ShortText | list[ShortText]]


class UpdatePaperScoringRequest(BaseModel):
    version: int = Field(gt=0)
    scoring: PaperScoring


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
    question_levels: dict[str, QuestionLevel] = Field(default_factory=dict)
    question_classification: dict[str, QuestionClassification] = Field(default_factory=dict)
    question_chapters: dict[str, FolderId] = Field(default_factory=dict)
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


class UpdatePaperAnswersResponse(PaperResponse):
    # Số bài đã nộp được chấm lại theo đáp án mới (đề nháp hoặc không đổi gì thì 0).
    regraded: int


class PracticeSettings(BaseModel):
    grade: Literal[0, 10, 11, 12] | None = None
    difficulties: dict[str, Literal["Nhận biết", "Thông hiểu", "Vận dụng", "Vận dụng cao"]] = Field(default_factory=dict, max_length=500)


class PaperTopicsRequest(BaseModel):
    classification_changes: dict[str, QuestionClassification | None] = Field(default_factory=dict, max_length=300)
    previous_classification: dict[str, QuestionClassification] = Field(default_factory=dict, max_length=300)
    practice: PracticeSettings | None = None
    previous_practice: PracticeSettings | None = None
    topics: dict[str, str] = Field(max_length=500)
    previous_topics: dict[str, str] = Field(max_length=500)


class PaperTopics(BaseModel):
    practice: PracticeSettings
    question_ids: list[str]
    topics: dict[str, str]


class CreatePaperResponse(BaseModel):
    paper_id: int
    missing: list[str]


class PaperScoringResponse(BaseModel):
    paper_id: int
    version: int
    # False: đề đang chấm theo thang cũ, `scoring` là thang gợi ý cho ra cùng điểm để cô sửa tiếp.
    custom: bool
    scoring: PaperScoring
    editable: bool
    blocked_reason: str | None
    # Số kỳ đã phát hành dùng đề, giữ thang riêng từ lúc phát hành.
    exam_count: int


class ExamAnswersResponse(PaperResponse):
    exam_id: int
    exam_title: str
    exam_scale: PaperScoring | None
    submitted: int
    released: bool
    regraded: int = 0
    changed_students: int = 0
