from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, PositiveInt


class PromotionStudent(BaseModel):
    student_id: int
    full_name: str
    phone_number: str
    grade: int
    next_grade: int
    version: int
    # in_class: còn thuộc lớp cũ, phải kết thúc lớp hoặc cho rời lớp trước. promoted: vừa chuyển khối gần đây.
    status: Literal["ready", "in_class", "promoted"]
    promoted_at: datetime | None
    # Em vừa chuyển nhầm, chưa được xếp lớp hay làm bài ở khối mới: cô hoàn tác được.
    can_undo: bool = False


class PromotionPreview(BaseModel):
    students: list[PromotionStudent]


class PromotionSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")

    student_id: PositiveInt
    version: int = Field(ge=0, strict=True)


class PromoteStudents(BaseModel):
    model_config = ConfigDict(extra="forbid")

    students: list[PromotionSelection] = Field(min_length=1, max_length=5000)


class PromotionResult(BaseModel):
    promoted: int
