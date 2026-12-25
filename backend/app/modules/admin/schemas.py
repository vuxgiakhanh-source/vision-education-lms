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
    school: str | None = Field(default=None, max_length=255)
    parent: str | None = Field(default=None, pattern=r"^0[0-9]{9}$")

    @model_validator(mode="after")
    def student_fields(self):
        if self.role != "student" and any(
            value is not None for value in (self.date_of_birth, self.school, self.parent)
        ):
            raise ValueError("Ngày sinh, trường học và số điện thoại phụ huynh chỉ dành cho học sinh.")
        return self


class Change(Form):
    action: Literal["lock", "unlock", "reset", "revoke", "session", "edit"]
    version: int
    session_id: int | None = None
    person: Person | None = None


class Pulse(Form):
    area: Literal["materials", "schedule", "other"]
    view: bool = False
