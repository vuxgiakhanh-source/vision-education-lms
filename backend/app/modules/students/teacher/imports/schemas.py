from pydantic import BaseModel, Field


class StudentLine(BaseModel):
    line: int
    name: str
    phone: str
    parent: str
    school: str
    grade: str
    classroom: str
    class_id: int | None = None
    errors: list[str] = Field(default_factory=list)


class ImportResult(BaseModel):
    rows: list[StudentLine]
    fingerprint: str
    passwords: list[str] | None = None
