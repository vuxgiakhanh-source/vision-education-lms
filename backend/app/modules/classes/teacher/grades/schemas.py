from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

# scored: đã nộp và có điểm; ungraded: đã nộp nhưng chưa có điểm; in_progress: đang làm;
# open: chưa làm nhưng kỳ thi chưa đóng; missing: kỳ thi đã đóng mà không nộp; not_assigned: em không được giao.
CellStatus = Literal["scored", "ungraded", "in_progress", "open", "missing", "not_assigned"]


class GradeExam(BaseModel):
    id: int
    title: str
    opens_at: datetime
    closes_at: datetime


class GradeCell(BaseModel):
    exam_id: int
    status: CellStatus
    score: float | None = None  # thang 10


class GradeStudent(BaseModel):
    id: int
    full_name: str
    date_of_birth: date | None = None
    average: float | None
    needs_attention: bool
    cells: list[GradeCell]


class ClassGrades(BaseModel):
    name: str
    exams: list[GradeExam]
    students: list[GradeStudent]
