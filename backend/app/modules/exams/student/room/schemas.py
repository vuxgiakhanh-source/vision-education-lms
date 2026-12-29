from datetime import datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    Field,
    PlainSerializer,
    StringConstraints,
    field_validator,
)

from app.core.clock import to_center_iso
from app.modules.exams.domain.kind import ExamKind
from app.modules.exams.source_files.docx_images import docx_image_type

DeviceId = Annotated[str, StringConstraints(strip_whitespace=True, min_length=8, max_length=64)]


CenterTime = Annotated[datetime, PlainSerializer(to_center_iso, return_type=str, when_used="json")]


class StudentExamItem(BaseModel):
    next_change_ms: int | None = None
    kind: ExamKind = "exam"
    homework_week: int | None = Field(default=None, exclude_if=lambda value: value is None)
    # Khối của lớp nhận bài: số buổi đếm lại từ đầu khi em lên khối mới.
    homework_grade: int | None = Field(default=None, exclude_if=lambda value: value is None)
    homework_status: Literal["pending", "due_soon", "overdue", "submitted", "finalizing"] | None = None
    homework_due_at: CenterTime | None = None
    exam_id: int
    title: str
    opens_at: CenterTime
    closes_at: CenterTime
    duration_minutes: int
    state: Literal["upcoming", "lobby", "open", "in_progress", "submitted", "closed"]
    attempt_id: int | None
    deadline_at: CenterTime | None
    receipt_code: str | None
    # Chỉ có ở phòng chờ: số giây tới giờ mở, tính theo đồng hồ máy chủ để không lệch theo máy học sinh.
    opens_in_seconds: int | None = None


class StudentExamScore(BaseModel):
    attempt_id: int
    submitted_at: CenterTime
    title: str
    score: Decimal | None
    max_score: Decimal | None


class StudentExamTopicBreakdown(BaseModel):
    name: str
    correct: int
    total: int
    submitted_at: CenterTime


class StudentExamStatistics(BaseModel):
    scores: list[StudentExamScore]
    topics: list[StudentExamTopicBreakdown]


class StartRequest(BaseModel):
    device_id: DeviceId
    has_lobby_pdf: bool = Field(default=False, strict=True)


class StudentQuestionBlock(BaseModel):
    kind: Literal["text", "formula", "image", "table"]
    text: str = ""
    latex: str = ""
    ref: str = ""
    rows: list[list[list["StudentQuestionBlock"]]] | None = Field(default=None, exclude_if=lambda value: value is None)

    @field_validator("ref")
    @classmethod
    def browser_image_reference(cls, value: str) -> str:
        return value if docx_image_type(value) else ""


class StudentQuestionContent(BaseModel):
    stem: list[StudentQuestionBlock]
    options: dict[str, list[StudentQuestionBlock]]
    edits: dict[str, str] = Field(default_factory=dict)


class PaperQuestion(BaseModel):
    id: str
    number: int
    type: Literal["multiple_choice", "true_false", "short_answer"]
    options: list[str] | None = None
    option_labels: dict[str, str] | None = Field(default=None, exclude_if=lambda value: value is None)
    statements: list[str] | None = None
    page: int | None = None
    content: StudentQuestionContent | None = None


class PaperSection(BaseModel):
    title: str
    questions: list[PaperQuestion]


class StudentPaper(BaseModel):
    kind: Literal["pdf", "structured"]
    title: str
    sections: list[PaperSection]
    has_file: bool
    page_view: bool = Field(default=False, exclude_if=lambda value: not value)


class StudentExamReview(BaseModel):
    paper: StudentPaper
    pdf_size: int | None = Field(default=None, exclude_if=lambda value: value is None)
    receipt_code: str | None
    score: Decimal | None
    max_score: Decimal | None
    answers: dict[str, Any]
    # Cô có mở đáp án cho kỳ thi hay không, để giải thích khi correct_answers chưa có.
    answers_enabled: bool
    correct_answers: dict[str, Any] | None = Field(default=None, exclude_if=lambda value: value is None)
    short_answer_matches: dict[str, bool] | None = Field(default=None, exclude_if=lambda value: value is None)


class AttemptState(BaseModel):
    attempt_id: int
    status: str
    started_at: CenterTime
    deadline_at: CenterTime
    server_now: CenterTime
    answers: dict[str, Any]
    answers_version: int
    # None: máy này phải xác nhận chuyển máy (take-over) trước khi được ghi.
    write_epoch: int | None
    takeover_required: bool
    receipt_code: str | None
    attempt_token: str
    # away_count, away_ms, fullscreen_exit_count, offline_count: bộ đếm của máy chủ để máy mới đếm tiếp.
    integrity: dict[str, int] = {}


class StartResponse(AttemptState):
    paper: StudentPaper
    lobby_pdf_key: str | None = Field(default=None, repr=False, exclude_if=lambda value: value is None)


class TakeOverRequest(BaseModel):
    device_id: DeviceId


class ProgressIn(BaseModel):
    current_item: str | None = Field(default=None, max_length=40)
    item_ms: dict[str, int] | None = None
    away_count: int = Field(default=0, ge=0, le=100_000)
    away_ms: int = Field(default=0, ge=0, le=10**10)
    fullscreen_exit_count: int = Field(default=0, ge=0, le=100_000)
    offline_count: int = Field(default=0, ge=0, le=100_000)


class SaveRequest(BaseModel):
    epoch: int = Field(gt=0)
    base_version: int = Field(ge=0)
    # Kiểm hình dạng chi tiết ở domain/answers.py (giá trị đúng/sai phải là true/false thật).
    answers: dict[str, Any]
    previous_answers: dict[str, Any] | None = None
    progress: ProgressIn | None = None


class LobbyState(BaseModel):
    state: Literal["upcoming", "lobby", "open", "closed", "cancelled"]
    opens_at: CenterTime
    closes_at: CenterTime
    duration_minutes: int
    server_now: CenterTime


class AttemptControl(BaseModel):
    action: Literal["cancelled", "force_submitted"]
    receipt_code: str | None = None


class AttemptTiming(BaseModel):
    deadline_at: CenterTime
    server_now: CenterTime
    # Có khi giáo viên vừa gia hạn quá hạn của token đang dùng: trình duyệt thay token cũ bằng token này.
    attempt_token: str | None = None
    # Quyền ghi hiện hành. Máy cũ thấy số lớn hơn số mình giữ thì khóa nhập ngay (lượt đã chuyển máy).
    write_epoch: int | None = None


class SaveResponse(AttemptTiming):
    answers_version: int


class SubmitRequest(BaseModel):
    epoch: int = Field(gt=0)
    request_id: Annotated[str, StringConstraints(min_length=8, max_length=64)]
    answers: dict[str, Any]


class Receipt(BaseModel):
    attempt_id: int
    status: str
    receipt_code: str
    submitted_at: CenterTime
    content_digest: str
    late: bool
    # Điểm của lượt đã chấm, độc lập với quyền xem đáp án đúng.
    score: Decimal | None = None
    max_score: Decimal | None = None


class IntegritySnapshot(BaseModel):
    epoch: int = Field(gt=0)
    away_count: int = Field(ge=0, le=100_000)
    away_ms: int = Field(ge=0, le=10**10)
    fullscreen_exit_count: int = Field(ge=0, le=100_000)
    offline_count: int = Field(ge=0, le=100_000)


class EventsRequest(BaseModel):
    # Token trong thân yêu cầu vì navigator.sendBeacon không đặt được header Authorization.
    attempt_token: str = Field(max_length=2000)
    events: list[dict[str, Any]] = Field(max_length=50)
    integrity: IntegritySnapshot | None = None


class EventsResponse(BaseModel):
    recorded: int
