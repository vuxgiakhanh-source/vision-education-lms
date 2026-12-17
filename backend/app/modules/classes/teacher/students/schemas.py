from pydantic import BaseModel, Field, PositiveInt


class Placement(BaseModel):
    student_id: PositiveInt
    version: int = Field(ge=0)


class AddStudents(BaseModel):
    students: list[Placement] = Field(min_length=1)
