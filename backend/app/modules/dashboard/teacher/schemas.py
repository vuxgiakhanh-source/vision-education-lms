from datetime import date

from pydantic import BaseModel


class StudentAlert(BaseModel):
    id: int
    name: str
    group: str
    score_warning: bool
    absence_warning: bool
    reminded: bool
    version: str


class ReminderRequest(BaseModel):
    version: str


class AttentionSummary(BaseModel):
    total: int
    students: list[StudentAlert]


class MaterialTask(BaseModel):
    session_id: int
    grade: int
    week: int
    date: date


class AttendanceTask(BaseModel):
    session_id: int
    class_name: str
    grade: int
    date: date


class TeacherTasks(BaseModel):
    attendance: list[AttendanceTask]
    materials: list[MaterialTask]
    period: str
    unpaid: int | None
