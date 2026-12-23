from typing import Literal

from pydantic import Field, model_validator

from app.core.birth_date import BirthDate
from app.core.system_settings import Form, Options


class SaveOptions(Form):
    version: int = Field(ge=0)
    data: Options


class Person(Form):
    name: str = Field(min_length=1, max_length=150)
    phone: str = Field(pattern=r"^0[0-9]{9}$")
    role: Literal["teacher", "teaching_assistant", "student"]
    grade: Literal[10, 11, 12] | None = None


class CreatePerson(Person):
    date_of_birth: BirthDate | None = None

    @model_validator(mode="after")
    def student_fields(self):
        if self.date_of_birth is not None and self.role != "student":
            raise ValueError("Ngày sinh chỉ dành cho học sinh.")
        return self


class Change(Form):
    action: Literal["lock", "unlock", "reset", "revoke", "session", "edit"]
    version: int
    session_id: int | None = None
    person: Person | None = None


class Pulse(Form):
    area: Literal["materials", "schedule", "other"]
    view: bool = False
