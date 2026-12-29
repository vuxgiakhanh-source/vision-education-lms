from pydantic import BaseModel


class StudentClassMembers(BaseModel):
    class_name: str
    teacher_name: str | None
    assistant_name: str | None
    names: list[str]
    my_index: int | None
