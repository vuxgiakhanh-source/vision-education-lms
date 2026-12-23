from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class WeeklySlot(BaseModel):
    weekday: int = Field(ge=0, le=6, strict=True)
    shift: Literal["morning", "afternoon", "evening"]


class WeeklySchedule(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    first_date: date
    # Bỏ trống thì mỗi lịch chỉ có một buổi.
    last_date: date | None = None
    weekly_slots: list[WeeklySlot] = Field(min_length=1, max_length=21)


class AddSessions(WeeklySchedule):
    # Một lần mở hộp Thêm buổi học; gửi lại cùng mã trả về kết quả cũ.
    request_id: UUID


class CreateClass(WeeklySchedule):
    assistant_id: int = Field(gt=0, strict=True)
    title: str = Field(min_length=1, max_length=60)
    grade: Literal[10, 11, 12]
    capacity: int = Field(ge=1, le=2147483647, strict=True)


class SlotOption(BaseModel):
    id: int
    name: str
    grade: int
    week: int
    shifts_later: bool


class InsertLesson(BaseModel):
    model_config = ConfigDict(extra="forbid")

    day: date
    shift: Literal["morning", "afternoon", "evening"]
    expected_week: int = Field(gt=0, strict=True)
    shifts_later: bool = Field(strict=True)
    request_id: UUID


class AddSessionsResult(BaseModel):
    added_sessions: int


class UpdateClass(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=60)
    capacity: int = Field(ge=1, le=2147483647, strict=True)
    # Giá trị cô thấy lúc mở hộp Cài đặt; khác DB nghĩa là tab khác vừa sửa lớp.
    assistant_id: int | None = Field(default=None, gt=0, strict=True)
    previous_assistant_id: int | None = Field(default=None, gt=0, strict=True)
    previous_title: str = Field(max_length=60)
    previous_capacity: int = Field(ge=0, le=2147483647, strict=True)
    # Lát 4.2: đính chính khối khi tạo nhầm. Bỏ trống thì giữ khối cũ.
    grade: Literal[10, 11, 12] | None = None
    previous_grade: Literal[10, 11, 12] | None = None


class EndDecision(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    id: int = Field(gt=0)
    outcome: Literal["finished", "unplaced", "transfer"]
    target: int | None = Field(default=None, gt=0)


class EndClassRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    reason: Literal["merge", "finished"]
    revision: str = Field(min_length=64, max_length=64)
    decisions: list[EndDecision]


class EndClassResult(BaseModel):
    cancelled_sessions: int
    released_students: int
    returned_transfers: int


class RestoreClassResult(BaseModel):
    restored_sessions: int
    skipped_sessions: int
    returned_students: int


class ClassOverview(BaseModel):
    id: int
    name: str
    grade: int
    capacity: int
    students: int
    lessons: int
    status: Literal["upcoming", "active", "live", "ended"]
    schedule: list[str]
    first_date: date | None
