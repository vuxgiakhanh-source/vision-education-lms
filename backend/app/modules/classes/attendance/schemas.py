from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, NaiveDatetime, PositiveInt

from app.modules.sessions.schemas import TeachingSessionResponse


AttendanceAssignment = Literal["assigned", "transferred_in", "transferred_out"]
AttendanceStatus = Literal["present", "absent", "pending"]


class AttendanceStatusRequest(BaseModel):
    status: AttendanceStatus


class AttendanceClass(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    grade: int


class AttendanceClassTotals(BaseModel):
    class_id: int
    class_name: str
    present: int = 0
    absent: int = 0


class ClassAttendanceSchedule(BaseModel):
    default_session_id: int | None
    sessions: list[TeachingSessionResponse]


class AttendanceStudent(BaseModel):
    student_id: int
    full_name: str
    date_of_birth: date | None = None
    note: str | None = None
    assignment: AttendanceAssignment
    present: bool
    absent: bool = False
    destination: str | None = None
    destination_session_id: int | None = None
    can_mark_after_close: bool = False
    removal_id: str | None = None
    previous_session_label: str | None = None


class SessionAttendanceResponse(BaseModel):
    session_id: int
    can_mark: bool
    students: list[AttendanceStudent]
    closed_at: datetime | None = None
    can_add: bool = False
    note: str | None = None


class AttendanceNoteRequest(BaseModel):
    # MySQL TEXT stores up to 65,535 bytes. Leave room for four bytes per character.
    note: str = Field(max_length=16_000)


class AttendanceTransferOption(BaseModel):
    session_id: int
    label: str
    starts_at: datetime
    ends_at: datetime
    closed: bool = False


class AttendanceTransferOptions(BaseModel):
    original_session_id: int
    options: list[AttendanceTransferOption]
    present_in_current_session: bool = False


class AttendanceTransferRequest(BaseModel):
    original_session_id: PositiveInt
    target_session_id: PositiveInt
    expected_target_starts_at: NaiveDatetime
    expected_target_ends_at: NaiveDatetime
    clear_current_presence: bool = False
    allow_ended_sessions: bool = False


class AttendanceAdditionOrigin(BaseModel):
    original_session_id: int
    original_session_label: str
    current_session_id: int
    current_session_label: str


class AttendanceAdditionCandidate(BaseModel):
    student_id: int
    full_name: str
    origins: list[AttendanceAdditionOrigin]
    attended_sessions: list[AttendanceTransferOption]


class AttendanceAdditionRequest(BaseModel):
    original_session_id: PositiveInt
    expected_current_session_id: PositiveInt
    acknowledged_session_ids: list[PositiveInt]
