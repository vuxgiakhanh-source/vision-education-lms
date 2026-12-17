from pathlib import Path

from .exceptions import MaterialNotFound


def material_path(root: Path, relative: str) -> Path:
    root = root.resolve()
    path = (root / relative).resolve()
    if not path.is_relative_to(root):
        raise MaterialNotFound("Đường dẫn tệp không hợp lệ.")
    return path


def open_material_file(root: Path, relative: str) -> Path:
    path = material_path(root, relative)
    if not path.is_file():
        raise MaterialNotFound("Không tìm thấy tệp của tài liệu này trên máy chủ.")
    return path
