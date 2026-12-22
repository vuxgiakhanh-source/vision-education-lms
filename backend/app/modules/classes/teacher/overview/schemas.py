from datetime import date
from typing import Literal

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


class CreateClass(WeeklySchedule):
    assistant_id: int = Field(gt=0, strict=True)
    title: str = Field(min_length=1, max_length=60)
    grade: Literal[10, 11, 12]
    capacity: int = Field(ge=1, le=2147483647, strict=True)


class AddSessionsResult(BaseModel):
    added_sessions: int


class UpdateClass(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(min_length=1, max_length=60)
    capacity: int = Field(ge=1, le=2147483647, strict=True)
    # Giá trị cô thấy lúc mở hộp Cài đặt; khác DB nghĩa là tab khác vừa sửa lớp.
    previous_title: str = Field(max_length=60)
    previous_capacity: int = Field(ge=0, le=2147483647, strict=True)


class EndClassResult(BaseModel):
    cancelled_sessions: int
    released_students: int
    returned_transfers: int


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
