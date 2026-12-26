from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field

from ..temporary_transfers.schemas import PendingTemporaryTransfer
from ..upcoming.schemas import UpcomingSessionResponse


class WeeklySessionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    class_name: str
    grade: int | None = None
    teaching_week: int | None
    topic: str
    starts_at: datetime
    ends_at: datetime


class WeeklyScheduleResponse(BaseModel):
    week_start: date
    sessions: list[WeeklySessionResponse]
    my_session_ids: list[int]
    transferred_session_ids: list[int]


class ScheduleOverview(BaseModel):
    week: WeeklyScheduleResponse
    upcoming: UpcomingSessionResponse | None
    pending: list[PendingTemporaryTransfer]
    same_lesson: dict[int, list[WeeklySessionResponse]] | None = Field(default=None, exclude_if=lambda value: value is None)
