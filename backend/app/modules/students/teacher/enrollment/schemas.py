from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, PositiveInt, model_validator

from app.modules.schedule.student.permanent_transfers.schemas import (
    PermanentTransferOptionsResponse,
)
from app.modules.schedule.student.temporary_transfers.schemas import (
    TemporaryTransferOptionsResponse,
)


class EnrollmentOptions(BaseModel):
    actions: list[Literal["assign", "withdraw", "resume", "leave", "correct_grade", "permanent", "temporary"]]
    withdrawn: bool
    finished: bool
    version: int
    grade: int
    permanent: PermanentTransferOptionsResponse
    temporary: TemporaryTransferOptionsResponse | None
    session_classes: dict[int, str]


class EnrollmentChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["assign", "withdraw", "resume", "leave", "correct_grade"]
    version: int = Field(ge=0)
    enrollment_id: PositiveInt | None
    class_id: PositiveInt | None = None
    grade: Literal[10, 11, 12] | None = None

    @model_validator(mode="after")
    def grade_only_for_correction(self):
        if (self.action == "correct_grade") != (self.grade is not None):
            raise ValueError("Chỉ gửi khối khi sửa khối.")
        return self
