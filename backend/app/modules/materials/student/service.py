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

    def libraries(self, student_ids: set[int]) -> dict[int, StudentMaterialLibrary]:
        grades = self.repo.grades(student_ids)
        libraries = {None: StudentMaterialLibrary(grade=None, materials=[])}
        for grade in set(grades.values()):
            items = [MaterialInfo.model_validate(item) for item in self.repo.by_grade(grade)]
            libraries[grade] = StudentMaterialLibrary(grade=grade, materials=items)
        return {uid: libraries[grades.get(uid)] for uid in student_ids}

    def open(self, student_id: int, material_id: int) -> tuple[str, Path]:
        material = self.repo.visible_material(student_id, material_id)
        if material is None:
            raise MaterialNotFound("Tài liệu không có trong kho của em.")
        return material.name, open_material_file(self.root, material.storage_path)
