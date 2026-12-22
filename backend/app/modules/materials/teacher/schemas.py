from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class UpdateMaterial(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    description: str = Field(max_length=250)
    # Mô tả cô thấy lúc mở hộp sửa; khác DB nghĩa là tab khác vừa sửa.
    previous_description: str = Field(max_length=250)


class FolderNode(BaseModel):
    id: str = Field(pattern=r"^f-[a-f0-9-]{36}$")
    parent: str = Field(max_length=38)
    name: str = Field(min_length=1, max_length=80)
    kind: Literal["folder", "type"] = "folder"


class FolderTree(BaseModel):
    version: int = Field(ge=0)
    nodes: list[FolderNode] = Field(max_length=2000)
    assignments: dict[str, str] = Field(max_length=50000)
