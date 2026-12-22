from pathlib import Path, PureWindowsPath
from tempfile import TemporaryDirectory
from typing import BinaryIO
from uuid import UUID

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.core.logger import logger
from app.models.material import GradeMaterial
from app.modules.notifications.student import material_uploaded

from ..exceptions import MaterialNotFound
from ..repository import MaterialRepository
from ..schemas import MaterialInfo, MaterialKind
from ..service import material_path, open_material_file
from .exceptions import (
    InvalidFolder,
    InvalidMaterialFile,
    MaterialConflict,
    MaterialTooLarge,
)
from .schemas import FolderTree, UpdateMaterial

MAX_UPLOAD_BYTES = 50_000_000
TOO_LARGE_MESSAGE = "Mỗi tài liệu tối đa 50 MB."
_CHUNK = 64 * 1024
_OFFICE = b"PK\x03\x04"
_LEGACY_OFFICE = b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
# Đuôi tệp nhận và byte đầu tương ứng, để tệp đổi đuôi không lọt vào kho.
SIGNATURES = {
    ".pdf": b"%PDF-", ".docx": _OFFICE, ".pptx": _OFFICE, ".xlsx": _OFFICE,
    ".doc": _LEGACY_OFFICE, ".ppt": _LEGACY_OFFICE, ".xls": _LEGACY_OFFICE,
    ".png": b"\x89PNG\r\n\x1a\n", ".jpg": b"\xff\xd8\xff", ".jpeg": b"\xff\xd8\xff",
}


class MaterialService:
    def read_tree(self, owner, scope):
        row = self.repo.folder_tree(owner, scope)
        if not row:
            return FolderTree(version=0, nodes=[], assignments={})
        tree = FolderTree(version=row.version, nodes=row.nodes, assignments=row.assignments)
        if tree.assignments:
            grades = self.repo.item_grades(owner, scope)
            roots = self._roots(tree, scope)
            tree.assignments = {key: target for key, target in tree.assignments.items()
                                if grades.get(key) == roots[target]}
        return tree

    @staticmethod
    def _roots(tree, scope):
        nodes = {node.id: node for node in tree.nodes}
        names = set()
        roots = {}
        for node in tree.nodes:
            node.name = node.name.strip()
            key = (node.parent, node.name.casefold())
            if not node.name or key in names or len(nodes) != len(tree.nodes):
                raise InvalidFolder("Tên trống hoặc thư mục trùng nhau.")
            names.add(key)
            if scope == "documents" and node.kind == "type":
                raise InvalidFolder("Dạng bài chỉ dùng cho câu hỏi.")
            parent = node.parent
            depth = 1
            while parent in nodes:
                depth += 1
                if depth > 12 or nodes[parent].kind == "type":
                    raise InvalidFolder("Cây bị lặp, quá 12 cấp hoặc dạng bài chứa thư mục con.")
                parent = nodes[parent].parent
            if parent not in ("10", "11", "12"):
                raise InvalidFolder("Thiếu thư mục cha.")
            roots[node.id] = parent
        return roots

    @staticmethod
    def _validate_question_hierarchy(tree, previous):
        def paths(nodes):
            by_id = {node["id"]: node for node in nodes}
            result = {}
            for node in nodes:
                ancestors = []
                parent = node["parent"]
                while parent in by_id:
                    ancestors.append(parent)
                    parent = by_id[parent]["parent"]
                result[node["id"]] = (node["kind"], *ancestors, parent)
            return result

        old_paths = paths(previous)
        new_paths = paths([node.model_dump() for node in tree.nodes])
        for key, path in new_paths.items():
            if old_paths.get(key) == path:
                continue
            kind = path[0]
            depth = len(path) - 1
            if (kind == "type" and depth != 3) or (kind == "folder" and depth > 2):
                raise InvalidFolder("Dạng bài phải nằm ngay dưới bài, bài nằm trong chương của một khối.")

    def save_tree(self, owner, scope, tree):
        roots = self._roots(tree, scope)
        conflict = "Thư mục đã thay đổi. Tải lại trang trước khi chỉnh tiếp."
        try:
            with self.repo.transaction():
                row = self.repo.folder_tree(owner, scope, lock=bool(tree.version))
                if (row.version if row else 0) != tree.version:
                    raise MaterialConflict(conflict)
                if scope == "questions":
                    self._validate_question_hierarchy(tree, row.nodes if row else [])
                if tree.assignments:
                    grades = self.repo.item_grades(owner, scope)
                    for key, target in tree.assignments.items():
                        if target not in roots or grades.get(key) != roots[target]:
                            raise InvalidFolder("Nội dung đã thay đổi hoặc khác khối. Hãy tải lại trang.")
                if not row:
                    row = self.repo.create_tree(owner, scope)
                row.version = tree.version + 1
                row.nodes = [node.model_dump() for node in tree.nodes]
                row.assignments = tree.assignments
        except IntegrityError as error:
            raise MaterialConflict(conflict) from error
        return tree.model_copy(update={"version": tree.version + 1})

    def __init__(self, repository: MaterialRepository, storage_root: Path):
        self.repo = repository
        self.root = storage_root

    def list_materials(self, grade: int) -> list[MaterialInfo]:
        with self.repo.transaction():
            return [MaterialInfo.model_validate(row) for row in self.repo.by_grade(grade)]

    def upload(
        self, teacher_id: int, file: BinaryIO, filename: str | None, *, upload_id: UUID, grade: int,
        kind: MaterialKind, description: str, teaching_week: int | None, topic: str | None, is_reference: bool,
    ) -> MaterialInfo:
        name = PureWindowsPath(filename or "").name.strip()
        suffix = Path(name).suffix.lower()
        if not name or len(name) > 255 or any(ord(char) < 32 for char in name):
            raise InvalidMaterialFile("Tên tệp không hợp lệ.")
        chunk = file.read(_CHUNK)
        if suffix not in SIGNATURES:
            raise InvalidMaterialFile("Kho nhận tệp PDF, Word, PowerPoint, Excel và ảnh PNG, JPG.")
        if not chunk.startswith(SIGNATURES[suffix]):
            raise InvalidMaterialFile(f"Nội dung tệp không đúng định dạng {suffix}.")
        existing = self._existing(upload_id)
        if existing:
            return existing  # Trình duyệt gửi lại tệp đã lưu.

        folder = self.root / str(grade)
        folder.mkdir(mode=0o750, parents=True, exist_ok=True)
        with TemporaryDirectory(dir=folder) as temporary:
            partial = Path(temporary) / "upload"
            size = 0
            with partial.open("wb") as output:
                while chunk:
                    size += len(chunk)
                    if size > MAX_UPLOAD_BYTES:
                        raise MaterialTooLarge(TOO_LARGE_MESSAGE)
                    output.write(chunk)
                    chunk = file.read(_CHUNK)
            # Mỗi lượt tải một tên riêng, nên lượt lỗi xóa đúng tệp của mình.
            destination = folder / f"{upload_id}-{Path(temporary).name}{suffix}"
            partial.replace(destination)
        now = clock.center_local_now().replace(microsecond=0)
        material = GradeMaterial(
            upload_id=str(upload_id), grade=grade, name=name, description=description.strip(), kind=kind,
            teaching_week=teaching_week, topic=(topic or "").strip() or None, is_reference=is_reference,
            size_bytes=size, storage_path=destination.relative_to(self.root).as_posix(),
            created_by=teacher_id, created_at=now, updated_at=now,
        )
        try:
            with self.repo.transaction():
                self.repo.add(material)
                material_uploaded(self.repo.db, material)
                return MaterialInfo.model_validate(material)
        except IntegrityError:
            destination.unlink(missing_ok=True)
            existing = self._existing(upload_id)  # Hai lượt gửi cùng mã chạy song song.
            if existing:
                return existing
            raise
        except Exception:
            destination.unlink(missing_ok=True)
            raise

    def _existing(self, upload_id: UUID) -> MaterialInfo | None:
        with self.repo.transaction():
            row = self.repo.by_upload_id(str(upload_id))
            return MaterialInfo.model_validate(row) if row else None

    def update(self, material_id: int, data: UpdateMaterial) -> None:
        with self.repo.transaction():
            material = self.repo.get(material_id, lock=True)
            if material is None:
                raise MaterialNotFound("Tài liệu không còn trong kho.")
            if material.description == data.description:
                return
            if material.description != data.previous_description:
                raise MaterialConflict("Mô tả vừa được sửa ở nơi khác. Tải lại danh sách trước khi sửa tiếp.")
            material.description = data.description
            material.updated_at = clock.center_local_now().replace(microsecond=0)

    def delete(self, material_id: int) -> None:
        with self.repo.transaction():
            material = self.repo.get(material_id, lock=True)
            if material is None:
                return  # Gửi lại sau khi đã xóa.
            path = material_path(self.root, material.storage_path)
            self.repo.delete(material)
        # Xóa tệp sau khi DB đã ghi: nếu bước này lỗi thì chỉ dư một tệp, không có tài liệu nào mất tệp.
        try:
            path.unlink(missing_ok=True)
        except OSError as error:
            logger.warning("Chưa xóa được tệp tài liệu ({})", type(error).__name__)

    def open(self, material_id: int) -> tuple[str, Path]:
        with self.repo.transaction():
            material = self.repo.get(material_id)
            if material is None:
                raise MaterialNotFound("Tài liệu không còn trong kho.")
            name, relative = material.name, material.storage_path
        return name, open_material_file(self.root, relative)
