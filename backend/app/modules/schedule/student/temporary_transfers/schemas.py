from datetime import datetime
from typing import Literal

from pydantic import BaseModel, NaiveDatetime, PositiveInt


class TemporaryTransferSource(BaseModel):
    enrollment_id: int
    original_session_id: int
    current_session_id: int
    teaching_week: int | None
    topic: str
    starts_at: datetime
    ends_at: datetime
    makeup: bool = False


class TemporaryTransferOption(BaseModel):
    session_id: int
    starts_at: datetime
    ends_at: datetime


class TemporaryTransferChoice(TemporaryTransferOption):
    class_name: str
    topic: str


class TemporaryTransferOptionsResponse(BaseModel):
    source: TemporaryTransferSource | None
    options: list[TemporaryTransferChoice]
    blocked_reason: Literal[
        "NO_UPCOMING_SESSION", "MISSING_TEACHING_WEEK", "NO_ELIGIBLE_SESSIONS"
    ] | None


class ConfirmTemporaryTransferRequest(BaseModel):
    expected_enrollment_id: PositiveInt
    expected_current_session_id: PositiveInt
    expected_week: PositiveInt | None = None
    target_session_id: PositiveInt
    expected_target_starts_at: NaiveDatetime
    expected_target_ends_at: NaiveDatetime
    makeup: bool = False


class ConfirmChangedTransferRequest(BaseModel):
    target_session_id: PositiveInt
    expected_target_starts_at: NaiveDatetime
    expected_target_ends_at: NaiveDatetime


class PendingTemporaryTransfer(TemporaryTransferOption):
    original_session_id: int
    teaching_week: int
    topic: str
    class_name: str


class ConfirmTemporaryTransferResponse(BaseModel):
    original_session_id: int
    current_session_id: int


class TemporaryTransferConflictDetail(BaseModel):
    code: Literal["SOURCE_CHANGED", "ALREADY_PRESENT", "TARGET_UNAVAILABLE", "SESSION_TIME_CHANGED"]
    option: TemporaryTransferOption | None = None
