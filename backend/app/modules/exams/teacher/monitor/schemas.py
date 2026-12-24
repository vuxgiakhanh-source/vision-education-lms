from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_serializer,
    field_validator,
)

from app.core.clock import CENTER_TZ, to_center_iso
from app.modules.exams.domain.deadline import normalize_exam_time
from app.modules.exams.domain.kind import ExamKind
from app.modules.exams.student.room.schemas import StudentPaper

Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
ExamState = Literal["upcoming", "open", "ended", "cancelled"]


class _CenterTime(BaseModel):
    @field_serializer("*", when_used="json")
    def serialize_times(self, value: Any) -> Any:
        return to_center_iso(value) if isinstance(value, datetime) else value


class _AssignmentInfo(_CenterTime):
    homework_week: int | None = Field(default=None, exclude_if=lambda value: value is None)
    homework_mode: str | None = Field(default=None, exclude_if=lambda value: value is None)


class TeacherExamItem(_AssignmentInfo):
    kind: ExamKind = "exam"
    exam_id: int
    title: str
    status: Literal["published", "cancelled"]
    state: ExamState
    opens_at: datetime
    closes_at: datetime
    duration_minutes: int
    results_visible_at: datetime | None
    participants: int
    started: int
    finished: int
    submitted_students: int
    class_ids: list[int]
    class_names: list[str]


class StudentRow(_CenterTime):
    student_id: int
    full_name: str
    class_id: int | None = None
    class_name: str | None = None
    state: str
    attempt_id: int | None
    attempt_no: int | None
    answered: int
    current_item: str | None
    started_at: datetime | None
    deadline_at: datetime | None
    homework_due_at: datetime | None = None
    last_seen_at: datetime | None
    seconds_since_seen: int | None
    submitted_at: datetime | None
    score: Decimal | None
    max_score: Decimal | None
    away_count: int
    away_ms: int
    fullscreen_exit_count: int
    offline_count: int
    extra_attempt_reason: str | None
    receipt_code: str | None
    content_digest: str | None
    # Gợi ý để cô xem lại, không tự trừ điểm. Ngưỡng ở app/modules/exams/domain/integrity.py.
    integrity: Literal["ok", "warning", "flagged"]
    integrity_reasons: list[str]


class ExamMonitorInfo(_AssignmentInfo):
    read_only: bool = Field(default=False, exclude_if=lambda value: not value)
    kind: ExamKind = "exam"
    version: int
    title: str
    state: ExamState
    opens_at: datetime
    closes_at: datetime
    duration_minutes: int
    class_names: list[str]
    description: str | None
    show_correct_answers: bool
    results_visible_at: datetime | None = None
    results_scheduled_at: datetime | None = None
    paper_id: int


class MonitorResponse(_CenterTime):
    exam: ExamMonitorInfo | None = None
    server_now: datetime
    # Đếm theo trạng thái làm bài, thêm "total" và "flagged" (số em bị đánh dấu đỏ).
    totals: dict[str, int]
    students: list[StudentRow]


class ExamResultExportRow(_CenterTime):
    student_id: int
    class_id: int | None
    full_name: str
    class_name: str | None
    date_of_birth: date | None
    school_name: str | None
    score: Decimal | None


class ExamResultRow(ExamResultExportRow):
    is_current: bool
    attempt_id: int
    attempt_no: int
    submitted_at: datetime | None
    max_score: Decimal | None


class ExamResultReview(_CenterTime):
    attempt_no: int
    full_name: str
    submitted_at: datetime | None
    score: Decimal | None
    max_score: Decimal | None
    paper: StudentPaper
    source_file_id: int | None
    answers: dict[str, Any]
    correct_answers: dict[str, Any]
    short_answer_matches: dict[str, bool]


class MinutesAndReason(BaseModel):
    minutes: int = Field(ge=1, le=240)
    reason: Reason


class ReasonOnly(BaseModel):
    reason: Reason


class AddableStudent(BaseModel):
    student_id: int
    full_name: str
    grade: int
    phone_last_four: str


class AddExamStudentRequest(BaseModel):
    minutes_after_close: int | None = Field(default=None, ge=1, le=240, strict=True)
    student_id: int = Field(gt=0, strict=True)


class AddExamStudentResult(BaseModel):
    student_id: int
    full_name: str
    added: bool


class ExtraAttemptRequest(BaseModel):
    reason: Reason | None = None
    minutes: int | None = Field(default=None, ge=1, le=240)
    previous_attempt_id: int | None = Field(default=None, gt=0, strict=True)


class LateSubmissionItem(_CenterTime):
    attempt_no: int
    in_progress: bool
    official_count: int
    late_count: int
    changed_count: int
    official_digest: str
    late_id: int
    attempt_id: int
    student_id: int
    received_at: datetime
    reason: str | None
    decision: Literal["pending", "accepted", "rejected"]
    receipt_code: str | None


class LateDecisionRequest(BaseModel):
    official_digest: str | None = Field(default=None, pattern="^[a-f0-9]{64}$")
    accept: bool
    reason: Reason


class ScheduleChange(BaseModel):
    version: int = Field(gt=0, strict=True)
    previous_close: datetime
    opens_at: datetime
    closes_at: datetime
    duration_minutes: int = Field(gt=0, le=2147483647, strict=True)

    @field_validator("opens_at", "closes_at", "previous_close")
    @classmethod
    def center_time(cls, value: datetime) -> datetime:
        return normalize_exam_time(value)


class ExamInfoChange(BaseModel):
    """Lát 3.1: sửa tên và mô tả kỳ thi đã phát hành. Giới hạn như bản nháp."""
    model_config = ConfigDict(extra="forbid")
    version: int = Field(gt=0, strict=True)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    description: str | None = Field(default=None, max_length=200)


class HomeworkDeadlineChange(BaseModel):
    """Lát 3.3: đổi hạn chung của bài tập hạn cố định."""
    model_config = ConfigDict(extra="forbid")
    version: int = Field(gt=0, strict=True)
    previous_close: datetime
    closes_at: datetime

    @field_validator("closes_at", "previous_close")
    @classmethod
    def center_time(cls, value: datetime) -> datetime:
        return normalize_exam_time(value)


class ResultsVisibilityRequest(BaseModel):
    # None là ẩn điểm. Giờ không có múi giờ được hiểu là giờ Việt Nam.
    visible_at: datetime | None

    @field_validator("visible_at")
    @classmethod
    def to_center_time(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is not None:
            value = value.astimezone(CENTER_TZ)
        return value.replace(tzinfo=None, microsecond=0)


class ActionResult(_CenterTime):
    ok: bool = True
    deadline_at: datetime | None = None
    attempt_id: int | None = None
    receipt_code: str | None = None
    score: Decimal | None = None
    extended_attempts: int | None = None
