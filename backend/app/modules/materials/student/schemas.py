from pydantic import BaseModel, Field

from ..schemas import MaterialInfo


class DocumentFolder(BaseModel):
    id: str
    parent: str
    name: str


class StudentMaterialLibrary(BaseModel):
    grade: int | None
    materials: list[MaterialInfo]
    folders: list[DocumentFolder] = Field(default_factory=list, exclude_if=lambda value: not value)
    assignments: dict[str, str] = Field(default_factory=dict, exclude_if=lambda value: not value)
