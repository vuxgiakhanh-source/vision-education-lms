from datetime import date
from uuid import UUID
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ..overview.schemas import WeeklySlot


class RecurringSlot(WeeklySlot, extra="forbid"):
    source: str | None = Field(default=None, max_length=32)


class WeeklyChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    revision: str = Field(min_length=64, max_length=64)
    mode: Literal["append", "edit"]
    first: date
    last: date
    slots: list[RecurringSlot] = Field(max_length=21)
    # Mã do trình duyệt sinh cho mỗi nội dung lưu; gửi lại cùng mã thì nhận lại kết quả lần trước.
    request_id: UUID | None = None
