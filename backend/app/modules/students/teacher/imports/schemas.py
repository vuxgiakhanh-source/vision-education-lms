from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints

from app.core.birth_date import BirthDate

RequiredName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^0[0-9]{9}$")]


class CreateStudentRequest(BaseModel):
    name: RequiredName
    phone: Phone
    school: RequiredName
    parent: Phone | None = None
    date_of_birth: BirthDate | None = None
    grade: Literal[10, 11, 12]
    class_id: Annotated[int, Field(gt=0)] | None = None


class CreatedStudent(BaseModel):
    id: int


class StudentClassOption(BaseModel):
    id: int
    name: str
    grade: int
    count: int
    capacity: int


class StudentCreateOptions(BaseModel):
    class_required: bool
    schools: list[str]
    classes: list[StudentClassOption]


class StudentLine(BaseModel):
    line: int
    name: str
    phone: str
    parent: str
    school: str
    grade: str
    classroom: str
    date_of_birth: date | None = None
    class_id: int | None = None
    errors: list[str] = Field(default_factory=list)


class ImportResult(BaseModel):
    rows: list[StudentLine]
    fingerprint: str
    passwords: list[str] | None = None
