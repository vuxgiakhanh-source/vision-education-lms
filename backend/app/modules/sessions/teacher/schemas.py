from datetime import date, datetime, timedelta
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, NaiveDatetime, PositiveInt


class TeachingSessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    duty: Literal['cover', 'swap', 'primary'] | None = Field(default=None, exclude_if=lambda v: v is None)
    # Giao diện dùng để biết hai buổi có cùng lớp không: tên lớp có thể đổi và không đủ để phân biệt.
    class_id: int
    class_name: str
    grade: int
    teaching_week: int | None
    topic: str
    starts_at: datetime
    ends_at: datetime


class SessionTime(BaseModel):
    starts_at: NaiveDatetime
    ends_at: NaiveDatetime


TargetDate = Annotated[date, Field(ge=date(1000, 1, 1), lt=date.max - timedelta(days=date.max.weekday()))]
TeachingShift = Literal["morning", "afternoon", "evening"]


class MoveSessionRequest(BaseModel):
    expected_time: SessionTime
    target_date: TargetDate
    target_shift: TeachingShift


class SwapSessionsRequest(BaseModel):
    other_session_id: PositiveInt
    expected_time: SessionTime
    expected_other_time: SessionTime


class ChangeFixedSlotRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_time: SessionTime
    # 0 = Chủ nhật, 1 = Thứ 2, …, 6 = Thứ 7; cùng quy ước với weekly_slots khi tạo lớp.
    target_weekday: int = Field(ge=0, le=6, strict=True)
    target_shift: TeachingShift
    # Cô đã xác nhận tráo với lớp này: lịch cố định của lớp đó chuyển sang khung cũ từ cùng tuần.
    swap_with_class_id: int | None = Field(default=None, strict=True)


class ChangeFixedSlotResponse(BaseModel):
    changed_sessions: int
    swapped_sessions: int = 0


class CancelSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_time: SessionTime


class CancelSessionResponse(BaseModel):
    # Số học sinh lớp khác đã chuyển vào học buổi này, nay quay về buổi gốc của mình.
    returned_students: int


class MakeupSessionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_date: TargetDate
    target_shift: TeachingShift


class MakeupSessionResponse(BaseModel):
    # Buổi học bài của tuần đã nghỉ. Giờ có thể khác khung cô chọn nếu phải xếp lại cho đúng thứ tự bài.
    session_id: int
    starts_at: datetime
    ends_at: datetime


class CancelledSessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    teaching_week: int
    topic: str
    starts_at: datetime
    ends_at: datetime


class UpdateSessionTopicRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    topic: str = Field(min_length=1, max_length=255)
    # Nội dung cô thấy lúc mở hộp sửa; khác với DB nghĩa là đã có người sửa trước.
    previous_topic: str = Field(max_length=255)
    expected_week: int | None = Field(default=None, ge=1, strict=True)
