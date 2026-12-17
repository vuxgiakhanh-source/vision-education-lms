from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict

MaterialKind = Literal["lesson", "exercise", "review", "summary", "other"]


class MaterialInfo(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    grade: int
    name: str
    description: str
    kind: MaterialKind
    teaching_week: int | None
    topic: str | None
    is_reference: bool
    size_bytes: int
    updated_at: datetime
