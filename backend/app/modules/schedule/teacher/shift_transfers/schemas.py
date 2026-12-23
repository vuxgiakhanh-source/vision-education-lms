from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, PositiveInt


class Assignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assistant_id: PositiveInt
    previous_id: PositiveInt | None


class Offer(BaseModel):
    model_config = ConfigDict(extra="forbid")
    session_id: PositiveInt
    recipient_id: PositiveInt | None = None
    exchange_id: PositiveInt | None = None


class Decision(BaseModel):
    action: Literal["accept", "reject", "cancel"]


class LessonAssignment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assistant_id: PositiveInt
    previous_id: PositiveInt | None
    starts_at: AwareDatetime
    ends_at: AwareDatetime
