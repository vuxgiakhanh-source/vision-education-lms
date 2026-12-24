from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, NaiveDatetime, PositiveInt

from app.modules.sessions.teacher.schemas import TeachingSessionResponse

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
    grade: int
    present: int = 0
    absent: int = 0
    # Lớp kết thúc trong tuần vẫn trả về để giữ số điểm danh của tuần, nhưng không còn tính là lớp đang quản lý.
    active: bool = True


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
    # Trợ giảng chính xem buổi đã đổi ca hoặc nhờ làm thay: chỉ xem, người này phụ trách điểm danh.
    handled_by: str | None = None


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
class StudentAttendanceHistoryItem(BaseModel):
    class_id: int
    grade: int
    current_grade: bool
    session_id: int
    class_name: str
    starts_at: datetime
    present: bool


class StudentAttendanceMove(BaseModel):
    kind: Literal["temporary", "permanent"]
    from_class: str
    to_class: str
    at: datetime


class StudentAttendanceSummary(BaseModel):
    present: int
    absent: int
    percent: int | None
    recent_absences: int
    recent_total: int
    absence_warning: bool
    absence_episode: str | None = None
    recovered_absence: str | None = Field(default=None, exclude=True)


class StudentAttendanceHistory(StudentAttendanceSummary):
    sessions: list[StudentAttendanceHistoryItem]
    moves: list[StudentAttendanceMove]


class MonthAttendanceSession(BaseModel):
    id: int
    teaching_week: int | None
    starts_at: datetime
    started: bool


class MonthAttendanceCell(BaseModel):
    # present: có mặt; absent: vắng; moved: đổi sang buổi lớp khác; unmarked: buổi đang diễn ra, chưa điểm danh.
    status: Literal["present", "absent", "moved", "unmarked"]
    destination: str | None = None
    # Kết quả ở ca em đổi sang; None khi ca đó chưa học hoặc chưa điểm danh.
    moved_result: Literal["present", "absent"] | None = None
    # Đã vắng ca gốc, chưa có kết quả ở ca học bù.
    awaiting_makeup: bool = False
    note: str | None = None

    @property
    def result(self) -> str:
        """Kết quả tính vào chuyên cần của lớp: em đổi ca thì theo ca em đã đến học, chưa học bù thì vẫn là vắng."""
        return self.moved_result or ("absent" if self.awaiting_makeup else self.status)


class MonthAttendanceStudent(BaseModel):
    student_id: int
    full_name: str
    cells: dict[int, MonthAttendanceCell]


class MonthAttendance(BaseModel):
    class_name: str
    year: int
    month: int
    sessions: list[MonthAttendanceSession]
    students: list[MonthAttendanceStudent]
