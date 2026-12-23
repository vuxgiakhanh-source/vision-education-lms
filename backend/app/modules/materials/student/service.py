from collections import defaultdict
from pathlib import Path

from app.core import clock

from ..exceptions import MaterialNotFound
from ..schemas import MaterialInfo
from ..service import open_material_file
from .repository import StudentMaterialRepository
from .schemas import DocumentFolder, StudentMaterialLibrary


def _folder_paths(tree):
    """Index validated grade roots and ancestor paths once for a batch of readers."""
    paths = {}
    if tree:
        nodes = {node["id"]: DocumentFolder.model_validate(node) for node in tree.nodes if node["kind"] == "folder"}
        for node in nodes.values():
            path = [node.id]
            parent = node.parent
            while parent in nodes and len(path) < 12:
                path.append(parent)
                parent = nodes[parent].parent
            if parent in ("10", "11", "12"):
                paths[node.id] = (node, int(parent), path)
    return paths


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
        tree = self.repo.folder_tree() if grades else None
        paths = _folder_paths(tree)
        placements = {}
        if tree:
            for item in public.values():
                target = tree.assignments.get(str(item.id))
                if target in paths and paths[target][1] == item.grade:
                    placements[item.id] = target
        libraries = {}
        for uid in student_ids:
            grade = grades.get(uid)
            items = {item.id: item for item in materials.get(grade, [])}
            for previous_grade, starts, ends in windows[uid]:
                for item in materials[previous_grade]:
                    if starts <= item.created_at <= ends:
                        items.setdefault(item.id, item)
            assignments = {str(key): placements[key] for key in items if key in placements}
            # Never disclose unrelated folder names from an earlier enrollment.
            historical = {ancestor for target in assignments.values() if paths[target][1] != grade
                          for ancestor in paths[target][2]}
            libraries[uid] = StudentMaterialLibrary(
                grade=grade, materials=[public[item_id] for item_id in items],
                folders=[node for node, root, _ in paths.values() if root == grade or node.id in historical],
                assignments=assignments,
            )
        return libraries

    def open(self, student_id: int, material_id: int) -> tuple[str, Path]:
        material = self.repo.visible_material(student_id, material_id, clock.center_local_now())
        if material is None:
            raise MaterialNotFound("Tài liệu không có trong kho của em.")
        return material.name, open_material_file(self.root, material.storage_path)
