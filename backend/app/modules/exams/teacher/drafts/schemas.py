from datetime import date, datetime, time
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_serializer,
    field_validator,
    model_validator,
)

from app.core.clock import to_center_iso
from app.modules.exams.domain.deadline import normalize_exam_time
from app.modules.exams.domain.kind import ExamKind

MAX_SIGNED_INT = 2_147_483_647
AudienceId = Annotated[int, Field(gt=0, le=MAX_SIGNED_INT, strict=True)]


class ExamDraftAudience(BaseModel):
    class_ids: list[AudienceId] = Field(default_factory=list)
    student_ids: list[AudienceId] = Field(default_factory=list)

    @field_validator("class_ids", "student_ids")
    @classmethod
    def normalize_ids(cls, value: list[int]) -> list[int]:
        return sorted(set(value))


class ExamAudienceClass(BaseModel):
    id: int
    name: str
    grade: int


class ExamAudienceStudent(BaseModel):
    id: int
    full_name: str


class ExamAudienceOptions(BaseModel):
    classes: list[ExamAudienceClass]
    students: list[ExamAudienceStudent]


class ExamDraftFields(BaseModel):
    kind: ExamKind = "exam"
    homework_week: AudienceId | None = None
    homework_mode: Literal["next_lesson", "fixed"] | None = None
    practice_grade: Literal[10, 11, 12] | None = None
    practice_tags: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]] | None = Field(default=None, max_length=12)

    @field_validator("practice_tags")
    @classmethod
    def unique_tags(cls, tags):
        if not tags:
            return None
        unique = {}
        for tag in tags:
            label = " ".join(tag.split())
            unique.setdefault(label.casefold(), label)
        return list(unique.values())

    paper_id: int | None = Field(default=None, gt=0, le=MAX_SIGNED_INT, strict=True)
    source_file_id: int | None = Field(default=None, gt=0, le=MAX_SIGNED_INT, strict=True)
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)] | None = None
    description: str | None = Field(default=None, max_length=200)
    opens_at: datetime | None = None
    closes_at: datetime | None = None
    schedule_inputs: dict[Literal["opens_at", "closes_at"], str] | None = None
    duration_minutes: int | None = Field(default=None, gt=0, le=MAX_SIGNED_INT, strict=True)
    audience: ExamDraftAudience | None = None
    show_correct_answers: bool = Field(default=False, strict=True)
    early_entry: bool = Field(default=True, strict=True)
    save_to_bank: bool = Field(default=True, strict=True)
    # None: cô chưa chọn đảo câu hay không; khi thi coi như đảo.
    shuffle_questions: bool | None = Field(default=None, strict=True)
    # Cô xác nhận tệp Word không có đáp án và cho học sinh xem cả trang. Chỉ có hiệu lực khi tắt đảo câu;
    # điều kiện tệp được kiểm lúc phát hành.
    page_view: bool = Field(default=False, strict=True)

    @field_validator("opens_at", "closes_at")
    @classmethod
    def normalize_center_time(cls, value: datetime | None) -> datetime | None:
        return normalize_exam_time(value) if value is not None else None

    @model_validator(mode="after")
    def validate_window(self) -> Self:
        if self.opens_at is not None and self.closes_at is not None and self.opens_at >= self.closes_at:
            raise ValueError("Giờ đóng phải sau giờ mở kỳ thi.")
        for field, value in (self.schedule_inputs or {}).items():
            if getattr(self, field) is not None:
                raise ValueError("Chỉ lưu phần ngày hoặc giờ khi thời điểm chưa đầy đủ.")
            day, separator, clock = value.partition("T")
            if not separator or bool(day) == bool(clock):
                raise ValueError("Thời điểm đang nhập phải có ngày hoặc giờ.")
            if day:
                parsed = date.fromisoformat(day)
                if parsed.year < 1000 or parsed.isoformat() != day:
                    raise ValueError("Ngày nằm ngoài khoảng lưu trữ.")
            elif len(clock) != 5 or time.fromisoformat(clock).isoformat(timespec="minutes") != clock:
                raise ValueError("Giờ phải có dạng HH:MM.")
        return self


class CreateExamDraftRequest(ExamDraftFields):
    autosave_key: UUID | None = None


class UpdateExamDraftRequest(ExamDraftFields):
    version: int = Field(gt=0, strict=True)


class PublishExamRequest(BaseModel):
    bank_grade: Literal[10, 11, 12] | None = None
    bank_category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)] | None = None
    version: int = Field(gt=0, strict=True)


class PublishExamResponse(BaseModel):
    exam_id: int
    participants: int
    # Học sinh cô chọn riêng nhưng tài khoản đã khóa hoặc không còn là học sinh: không được đưa vào danh sách thi.
    skipped_student_ids: list[int]


class CreateExamDraftResponse(BaseModel):
    exam_id: int


class ExamDraftResponse(BaseModel):
    kind: ExamKind
    homework_week: int | None
    homework_mode: str | None
    practice_grade: int | None
    practice_tags: list[str] | None
    model_config = ConfigDict(from_attributes=True)

    exam_id: int = Field(validation_alias="id")
    version: int
    autosave_key: str | None
    paper_id: int | None
    source_file_id: int | None
    title: str | None
    description: str | None
    opens_at: datetime | None
    closes_at: datetime | None
    schedule_inputs: dict[str, str] | None
    duration_minutes: int | None
    audience: ExamDraftAudience | None
    show_correct_answers: bool
    early_entry: bool
    save_to_bank: bool
    shuffle_questions: bool | None
    page_view: bool

    @field_serializer("opens_at", "closes_at")
    def serialize_center_time(self, value: datetime | None) -> str | None:
        return to_center_iso(value) if value is not None else None
