from datetime import date

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StudentProfile(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    full_name: str = Field(min_length=1, max_length=255)
    school_name: str | None = Field(min_length=1, max_length=255)
    date_of_birth: date | None
    parent_phone: str | None = Field(pattern=r"^0[0-9]{9}$")
    teacher_note: str | None = Field(max_length=2000)
    profile_version: int = Field(ge=0, strict=True)

    @field_validator("date_of_birth", mode="before")
    @classmethod
    def calendar_date(cls, value):
        if value is None or isinstance(value, date):
            return value
        if not isinstance(value, str) or len(value) != 10 or value[4] != "-" or value[7] != "-":
            raise ValueError("Ngày sinh phải có dạng YYYY-MM-DD")
        return date.fromisoformat(value)
