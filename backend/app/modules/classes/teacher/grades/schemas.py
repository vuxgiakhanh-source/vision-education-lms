from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from app.modules.exams.domain.result import ResultStatus

# not_assigned: em không được giao. Các trạng thái khác xem `ResultStatus`.
CellStatus = ResultStatus | Literal["not_assigned"]


class GradeExam(BaseModel):
    id: int
    title: str
    opens_at: datetime
    closes_at: datetime


class GradeCell(BaseModel):
    exam_id: int
    status: CellStatus
    score: float | None = None  # Thang 10. Bỏ thi là 0; None thì không tính vào trung bình.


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
