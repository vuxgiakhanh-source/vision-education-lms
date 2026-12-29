import unicodedata
from datetime import datetime
from pathlib import Path, PureWindowsPath
from tempfile import TemporaryDirectory
from typing import BinaryIO
from uuid import UUID

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.core.logger import logger
from app.models.material import GradeMaterial
from app.modules.notifications.student import material_deleted, material_uploaded

from ..exceptions import MaterialNotFound
from ..repository import MaterialRepository
from ..schemas import MaterialInfo, MaterialKind
from ..service import material_path, open_material_file
from .exceptions import (
    InvalidFolder,
    InvalidMaterialFile,
    InvalidMaterialInfo,
    MaterialConflict,
    MaterialTooLarge,
)
from .schemas import FolderTree, MaterialFields, UpdateMaterial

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
        row = self.repo.folder_tree()
        if not row:
            return FolderTree(version=0, nodes=[], assignments={})
        nodes = row.nodes if scope == "questions" else [n for n in row.nodes if n["kind"] == "folder"]
        assignments = row.assignments if scope == "documents" else self.repo.question_assignments(owner)
        tree = FolderTree(version=row.version, nodes=nodes, assignments=assignments)
        if tree.assignments:
            grades = self.repo.item_grades(owner, scope)
            roots = self._roots(tree, scope)
            tree.assignments = {key: target for key, target in tree.assignments.items()
                                if target in roots and grades.get(key) == roots[target]}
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
    def _validate_hierarchy(tree, previous):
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

    def _shared_tree(self, row, tree, scope, roots):
        previous = row.nodes if row else []
        full = tree
        if scope == "documents":
            # The document editor never receives types and must not silently drop them.
            hidden = [n for n in previous if n["kind"] == "type"]
            if any(n["parent"] not in roots for n in hidden):
                raise InvalidFolder("Bài còn dạng bài. Hãy chuyển dạng bài trong Ngân hàng câu hỏi trước.")
            if len(tree.nodes) + len(hidden) > 2000:
                raise InvalidFolder("Cây kiến thức tối đa 2000 mục.")
            full = FolderTree(version=tree.version, nodes=[*tree.nodes, *hidden], assignments={})
        current = self._roots(full, "questions")
        self._validate_hierarchy(full, previous)
        if previous:
            old = FolderTree(version=row.version, nodes=previous, assignments={})
            before = self._roots(old, "questions")
            kinds = {n.id: n.kind for n in full.nodes}
            if any(kinds.get(n.id, n.kind) != n.kind for n in old.nodes):
                raise InvalidFolder("Không thể đổi loại thư mục.")
            parents = {n.id: n.parent for n in full.nodes}
            affected = {n.id for n in old.nodes if current.get(n.id) != before[n.id]
                        or (parents.get(n.id) in ("10", "11", "12")) != (n.parent in ("10", "11", "12"))
                        or (n.kind == "type" and parents.get(n.id) != n.parent)}
            if affected and affected.intersection(self.repo.used_folders(row)):
                raise InvalidFolder("Mục còn tài liệu, câu hỏi hoặc đề đã phân loại. Hãy chuyển nội dung trước.")
        return full

    def save_tree(self, owner, scope, tree):
        roots = self._roots(tree, scope)
        conflict = "Thư mục đã thay đổi. Tải lại trang trước khi chỉnh tiếp."
        try:
            with self.repo.transaction():
                row = self.repo.folder_tree(lock=bool(tree.version))
                if (row.version if row else 0) != tree.version:
                    raise MaterialConflict(conflict)
                full = self._shared_tree(row, tree, scope, roots)
                if tree.assignments:
                    grades = self.repo.item_grades(owner, scope)
                    for key, target in tree.assignments.items():
                        if target not in roots or grades.get(key) != roots[target]:
                            raise InvalidFolder("Nội dung đã thay đổi hoặc khác khối. Hãy tải lại trang.")
                if not row:
                    row = self.repo.create_tree()
                row.version = tree.version + 1
                row.nodes = [node.model_dump() for node in full.nodes]
                if scope == "documents":
                    row.assignments = tree.assignments
                else:
                    self.repo.save_question_assignments(owner, tree.assignments, row.version)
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
        name, suffix, chunk = self._check_file(file, filename)
        existing = self._existing(upload_id)
        if existing:
            return existing  # Trình duyệt gửi lại tệp đã lưu.

        destination, size = self._store(file, chunk, grade, upload_id, suffix)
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

    @staticmethod
    def _check_file(file: BinaryIO, filename: str | None) -> tuple[str, str, bytes]:
        raw = unicodedata.normalize("NFC", filename or "")
        # Trình duyệt gửi nguyên tên tệp trên máy. Bỏ ký tự ẩn (Cc, Cf như đảo chiều chữ) để tên hiện ra đúng đuôi thật.
        raw = "".join(char for char in raw if unicodedata.category(char) not in ("Cc", "Cf"))
        if any(char in ':*?"<>|' for char in raw.replace("\\", "/").rsplit("/", 1)[-1]):
            raise InvalidMaterialFile('Tên tệp không được chứa \\ / : * ? " < > |. Đổi tên tệp rồi tải lại.')
        name = " ".join(PureWindowsPath(raw).name.split())
        suffix = Path(name).suffix.lower()
        if not name or len(name) > 255 or not Path(name).stem.strip():
            raise InvalidMaterialFile("Tên tệp không hợp lệ.")
        chunk = file.read(_CHUNK)
        if suffix not in SIGNATURES:
            raise InvalidMaterialFile("Kho nhận tệp PDF, Word, PowerPoint, Excel và ảnh PNG, JPG.")
        if not chunk.startswith(SIGNATURES[suffix]):
            raise InvalidMaterialFile(f"Nội dung tệp không đúng định dạng {suffix}.")
        return name, suffix, chunk

    def _store(self, file: BinaryIO, chunk: bytes, grade: int, upload_id: UUID, suffix: str) -> tuple[Path, int]:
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
        return destination, size

    def replace(
        self, material_id: int, file: BinaryIO, filename: str | None, *, upload_id: UUID, previous_updated_at: datetime,
    ) -> MaterialInfo:
        """Thay tệp, giữ id và created_at để thư mục, buổi, lớp và quyền xem vẫn trỏ đúng tài liệu.
        Không giữ bản cũ, không gửi thông báo (người dùng chốt 23/12/2026)."""
        _, suffix, chunk = self._check_file(file, filename)
        with self.repo.transaction():
            material = self.repo.get(material_id)
            if material is None:
                raise MaterialNotFound("Tài liệu không còn trong kho.")
            if material.upload_id == str(upload_id):
                return MaterialInfo.model_validate(material)  # Gửi lại lượt thay đã lưu.
            grade = material.grade
        destination, size = self._store(file, chunk, grade, upload_id, suffix)
        old = None
        try:
            with self.repo.transaction():
                material = self.repo.get(material_id, lock=True)
                if material is None:
                    raise MaterialNotFound("Tài liệu không còn trong kho.")
                if material.upload_id == str(upload_id):
                    destination.unlink(missing_ok=True)  # Hai lượt gửi cùng mã chạy song song.
                    return MaterialInfo.model_validate(material)
                if material.updated_at != previous_updated_at.replace(tzinfo=None, microsecond=0):
                    raise MaterialConflict("Tài liệu vừa được sửa ở nơi khác. Tải lại danh sách trước khi thay tệp.")
                stem = material.name[:-len(Path(material.name).suffix)] if Path(material.name).suffix else material.name
                name = stem + suffix
                if len(name) > 255:
                    raise InvalidMaterialInfo("Tên tài liệu quá dài khi đổi đuôi tệp. Rút ngắn tên rồi thay tệp.")
                old = material_path(self.root, material.storage_path)
                material.upload_id = str(upload_id)
                material.name = name
                material.size_bytes = size
                material.storage_path = destination.relative_to(self.root).as_posix()
                material.updated_at = clock.center_local_now().replace(microsecond=0)
                self.repo.db.flush()
                info = MaterialInfo.model_validate(material)
        except IntegrityError as error:
            destination.unlink(missing_ok=True)
            raise MaterialConflict("Mã lượt tải đã được dùng. Chọn lại tệp rồi lưu.") from error
        except Exception:
            destination.unlink(missing_ok=True)
            raise
        # Xóa tệp cũ sau khi DB đã ghi, giống luồng xóa tài liệu.
        try:
            if old is not None and old != destination:
                old.unlink(missing_ok=True)
        except OSError as error:
            logger.warning("Chưa xóa được tệp cũ của tài liệu ({})", type(error).__name__)
        return info

    def _existing(self, upload_id: UUID) -> MaterialInfo | None:
        with self.repo.transaction():
            row = self.repo.by_upload_id(str(upload_id))
            return MaterialInfo.model_validate(row) if row else None

    def update(self, material_id: int, data: UpdateMaterial) -> None:
        """Sửa tên và phân loại. Không gửi thông báo cho học sinh (người dùng chốt 23/12/2026)."""
        requested = data.model_dump(exclude={"previous"})
        with self.repo.transaction():
            material = self.repo.get(material_id, lock=True)
            if material is None:
                raise MaterialNotFound("Tài liệu không còn trong kho.")
            current = self._editable(material)
            if current == requested:
                return  # Gửi lại đúng thay đổi đã lưu.
            if current != data.previous.model_dump():
                raise MaterialConflict("Tài liệu vừa được sửa ở nơi khác. Tải lại danh sách trước khi sửa tiếp.")
            if data.name != material.name:
                self._check_name(data.name, material.name)
            if data.grade != material.grade:
                # Buổi và chủ đề thuộc chương trình của khối cũ: đổi khối phải chọn lại, như giao diện đang làm.
                if ((current["teaching_week"] is not None and data.teaching_week == current["teaching_week"])
                        or (current["topic"] and data.topic == current["topic"])):
                    raise InvalidMaterialInfo("Đổi khối thì bỏ buổi và chủ đề của khối cũ, rồi chọn lại theo khối mới.")
                # Thư mục gắn theo khối: tài liệu rời thư mục của khối cũ.
                self.repo.unassign_document(material.id)
            for field, value in requested.items():
                setattr(material, field, value)
            material.updated_at = clock.center_local_now().replace(microsecond=0)

    @staticmethod
    def _editable(material: GradeMaterial) -> dict:
        # Chuẩn hóa giống MaterialFields để dòng cũ còn khoảng trắng hay chủ đề rỗng không bị báo xung đột mãi.
        current = {field: getattr(material, field) for field in MaterialFields.model_fields}
        for field in ("name", "description", "topic"):
            if isinstance(current[field], str):
                current[field] = current[field].strip()
        current["topic"] = current["topic"] or None
        return current

    @staticmethod
    def _check_name(name: str, stored: str) -> None:
        # Giữ đuôi tệp để tệp tải về vẫn mở đúng chương trình.
        suffix = Path(stored).suffix
        if not suffix or not name.lower().endswith(suffix.lower()) or not name[:-len(suffix)].strip():
            raise InvalidMaterialInfo(f"Tên tài liệu phải giữ đuôi {suffix or 'cũ'}.")
        # Cc: ký tự điều khiển (kể cả DEL). Cf: ký tự ẩn như đảo chiều chữ, có thể giả một đuôi khác khi hiển thị.
        if any(char in '\\/:*?"<>|' or unicodedata.category(char) in ("Cc", "Cf") for char in name):
            raise InvalidMaterialInfo('Tên tài liệu không được chứa ký tự ẩn hoặc \\ / : * ? " < > |.')

    def delete(self, material_id: int) -> None:
        with self.repo.transaction():
            material = self.repo.get(material_id, lock=True)
            if material is None:
                return  # Gửi lại sau khi đã xóa.
            path = material_path(self.root, material.storage_path)
            self.repo.delete(material)
            self.repo.db.flush()
            material_deleted(self.repo.db, material)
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
