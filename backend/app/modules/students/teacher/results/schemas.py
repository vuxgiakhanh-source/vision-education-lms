from datetime import datetime

from pydantic import BaseModel


class AttemptResult(BaseModel):
    current_grade: bool
    class_id: int | None
    class_name: str | None
    grade: int | None
    exam_id: int
    title: str
    attempt_no: int
    status: str
    started_at: datetime
    submitted_at: datetime | None
    score: float | None
    max_score: float | None
    normalized: float | None
    latest: bool


class StudentResults(BaseModel):
    average: float | None
    highest: float | None
    counted: int
    needs_attention: bool
    attempts: list[AttemptResult]
