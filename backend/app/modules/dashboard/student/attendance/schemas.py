from typing import Literal

from pydantic import BaseModel


AttendanceState = Literal["upcoming", "open", "present", "closed"]


class StudentAttendanceLesson(BaseModel):
    id: int
    topic: str
    teaching_week: int | None
    starts_at: str
    ends_at: str
    state: AttendanceState


class StudentAttendanceResponse(BaseModel):
    server_now: str
    lesson: StudentAttendanceLesson | None
