from pydantic import BaseModel


class StudentClassMembers(BaseModel):
    class_name: str
    names: list[str]
    my_index: int | None
