from typing import Literal

from pydantic import BaseModel


AttendanceState = Literal["upcoming", "open", "present", "absent", "closed"]


class StudentAttendanceLesson(BaseModel):
    id: int
    topic: str
    class_name: str | None
    grade: int | None = None
    teaching_week: int | None
    starts_at: str
    ends_at: str
    state: AttendanceState


class StudentAttendanceResponse(BaseModel):
    server_now: str
    lesson: StudentAttendanceLesson | None


class StudentAttendanceTotals(BaseModel):
    present: int
    absent: int


class AttendanceOverview(StudentAttendanceResponse):
    totals: StudentAttendanceTotals
