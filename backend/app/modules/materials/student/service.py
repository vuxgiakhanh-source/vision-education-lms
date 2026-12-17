from pathlib import Path

from ..exceptions import MaterialNotFound
from ..schemas import MaterialInfo
from ..service import open_material_file
from .repository import StudentMaterialRepository
from .schemas import StudentMaterialLibrary


class StudentMaterialService:
    def __init__(self, repo: StudentMaterialRepository, root: Path):
        self.repo = repo
        self.root = root

    def library(self, student_id: int) -> StudentMaterialLibrary:
        grade = self.repo.grade(student_id)
        items = self.repo.by_grade(grade) if grade is not None else []
        return StudentMaterialLibrary(grade=grade, materials=[MaterialInfo.model_validate(item) for item in items])

    def open(self, student_id: int, material_id: int) -> tuple[str, Path]:
        material = self.repo.visible_material(student_id, material_id)
        if material is None:
            raise MaterialNotFound("Tài liệu không có trong kho của em.")
        return material.name, open_material_file(self.root, material.storage_path)
