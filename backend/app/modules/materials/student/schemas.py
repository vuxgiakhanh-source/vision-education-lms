from pydantic import BaseModel

from ..schemas import MaterialInfo


class StudentMaterialLibrary(BaseModel):
    grade: int | None
    materials: list[MaterialInfo]
