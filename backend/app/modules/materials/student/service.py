from pathlib import Path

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
        """Mọi học sinh đang học thấy toàn bộ tài liệu của trung tâm, không phân biệt khối (người dùng chốt 23/12).

        grade chỉ để giao diện mở sẵn đúng khối của em. Em đã nghỉ học không có kho.
        """
        grades = self.repo.grades(student_ids)
        if not grades:
            return {uid: StudentMaterialLibrary(grade=None, materials=[]) for uid in student_ids}
        public = [MaterialInfo.model_validate(item) for grade in (10, 11, 12) for item in self.repo.by_grade(grade)]
        tree = self.repo.folder_tree()
        paths = _folder_paths(tree)
        assignments = {}
        if tree:
            for item in public:
                target = tree.assignments.get(str(item.id))
                if target in paths and paths[target][1] == item.grade:
                    assignments[str(item.id)] = target
        folders = [node for node, _, _ in paths.values()]
        return {
            uid: StudentMaterialLibrary(grade=grades[uid], materials=public, folders=folders, assignments=assignments)
            if uid in grades else StudentMaterialLibrary(grade=None, materials=[])
            for uid in student_ids
        }

    def open(self, student_id: int, material_id: int) -> tuple[str, Path]:
        material = self.repo.visible_material(student_id, material_id)
        if material is None:
            raise MaterialNotFound("Tài liệu không có trong kho của em.")
        return material.name, open_material_file(self.root, material.storage_path)
