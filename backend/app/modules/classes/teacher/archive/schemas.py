from datetime import date

from pydantic import BaseModel


class FormerStudent(BaseModel):
    id: int
    name: str
    grade: int
    phone: str
    locked: bool
    can_unlock: bool
    withdrawn: bool
    finished: bool
    current: str | None
    version: int
    enrollment_version: int


class ArchivedStudent(BaseModel):
    id: int
    name: str
    phone: str
    score: float | None
    attendance: float | None


class ArchivedClass(BaseModel):
    id: int
    name: str
    grade: int
    start: date
    end: date
    size: int
    lessons: int
    score: float | None
    attendance: float | None
    students: list[ArchivedStudent]
