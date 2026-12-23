from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

MaterialKind = Literal["lesson", "exercise", "review", "summary", "other"]


class FolderNode(BaseModel):
    id: str = Field(pattern=r"^f-[a-f0-9-]{36}$")
    parent: str = Field(max_length=38)
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["folder", "type"] = "folder"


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
