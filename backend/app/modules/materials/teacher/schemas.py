from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..schemas import FolderNode, MaterialKind


class MaterialFields(BaseModel):
    """Thông tin cô sửa được sau khi tải lên. Tệp đã lưu giữ nguyên."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=255)
    grade: Literal[10, 11, 12]
    kind: MaterialKind
    teaching_week: int | None = Field(default=None, ge=1, le=1000)
    topic: str | None = Field(default=None, max_length=100)
    is_reference: bool
    description: str = Field(max_length=250)

    @field_validator("topic")
    @classmethod
    def empty_topic(cls, value: str | None) -> str | None:
        return value or None  # DB lưu chủ đề trống là NULL.


class UpdateMaterial(MaterialFields):
    # Thông tin cô thấy lúc mở hộp sửa; khác DB nghĩa là tab khác vừa sửa.
    previous: MaterialFields


class FolderTree(BaseModel):
    version: int = Field(ge=0)
    nodes: list[FolderNode] = Field(max_length=2000)
    assignments: dict[str, str] = Field(max_length=50000)
