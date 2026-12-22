from collections import defaultdict
from pathlib import Path

from app.core import clock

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
        windows = defaultdict(list)
        for uid, grade, starts, ends in self.repo.past_grade_windows(set(grades), clock.center_local_now()):
            windows[uid].append((grade, starts, ends))
        needed_grades = set(grades.values()) | {grade for entries in windows.values() for grade, _, _ in entries}
        materials = {grade: self.repo.by_grade(grade) for grade in needed_grades}
        # Validate public fields once per file. History windows still differ per student.
        public = {item.id: MaterialInfo.model_validate(item) for group in materials.values() for item in group}
        libraries = {}
        for uid in student_ids:
            grade = grades.get(uid)
            items = {item.id: item for item in materials.get(grade, [])}
            for previous_grade, starts, ends in windows[uid]:
                for item in materials[previous_grade]:
                    if starts <= item.created_at <= ends:
                        items.setdefault(item.id, item)
            libraries[uid] = StudentMaterialLibrary(
                grade=grade, materials=[public[item_id] for item_id in items],
            )
        return libraries

    def open(self, student_id: int, material_id: int) -> tuple[str, Path]:
        material = self.repo.visible_material(student_id, material_id, clock.center_local_now())
        if material is None:
            raise MaterialNotFound("Tài liệu không có trong kho của em.")
        return material.name, open_material_file(self.root, material.storage_path)
