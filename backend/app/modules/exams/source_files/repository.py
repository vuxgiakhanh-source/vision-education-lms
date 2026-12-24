"""Lưu và tìm tệp đề gốc trên đĩa.

Tách khỏi service để luồng phát đề cho học sinh (sau này trả tệp qua Nginx X-Accel-Redirect) dùng lại cùng quy tắc
đường dẫn: mọi tệp nằm trong <storage_root>/<owner_id>/<sha256>.<kind>.
"""

import os
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import BinaryIO, Literal
from zipfile import BadZipFile

from .safety import (
    LEGACY_OFFICE_MESSAGE,
    OLE_MAGIC,
    UNSUPPORTED_MESSAGE,
    XLSX_MESSAGE,
    UnsafeFileError,
    UnsupportedFormatError,
    detect_format,
    open_docx_parts,
)

ExamSourceKind = Literal["pdf", "docx"]

MAX_UPLOAD_BYTES = 50_000_000
UPLOAD_TOO_LARGE_MESSAGE = "Tệp đề vượt quá giới hạn 50 MB."
_SOURCE_CHUNK_SIZE = 64 * 1024


@dataclass(frozen=True)
class StoredSource:
    storage_path: str
    sha256: str
    size_bytes: int
    kind: ExamSourceKind


@contextmanager
def lock_source_storage(storage_root: Path, owner_id: int) -> Iterator[None]:
    """Nối việc ghi tệp với giao dịch metadata, đồng bộ với tiến trình dọn tệp."""
    owner_directory = storage_root / str(owner_id)
    owner_directory.mkdir(mode=0o750, parents=True, exist_ok=True)
    with (owner_directory / ".sources.lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt

            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_LOCK, 1)
        else:
            import fcntl

            fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        # Đóng descriptor giải phóng khóa trên cả hai nền tảng.
        yield


# Người dùng chốt 24/12/2026: tạm chặn học sinh tải đề PDF ở Tự luyện, chỉ nhận Word.
PDF_NOT_ALLOWED_MESSAGE = "Tự luyện tạm thời chỉ nhận đề Word (.docx). Hãy tải bản Word của đề."


@contextmanager
def save_source(file: BinaryIO, storage_root: Path, owner_id: int, *, allow_pdf: bool = True) -> Iterator[StoredSource]:
    """Kiểm tệp trước, rồi giữ khóa từ lúc đặt tên đích đến khi bên gọi lưu xong metadata."""
    chunk = file.read(_SOURCE_CHUNK_SIZE)
    is_pdf = chunk.startswith(b"%PDF-")
    if is_pdf and not allow_pdf:
        raise UnsupportedFormatError(PDF_NOT_ALLOWED_MESSAGE)
    if chunk.startswith(OLE_MAGIC):
        raise UnsupportedFormatError(LEGACY_OFFICE_MESSAGE)
    if not is_pdf and not chunk.startswith(b"PK\x03\x04"):
        raise UnsupportedFormatError(UNSUPPORTED_MESSAGE)

    owner_directory = storage_root / str(owner_id)
    # 0o750: nhóm `lms` đọc được để Nginx (thêm www-data vào nhóm lms) gửi tệp qua X-Accel-Redirect; người khác không.
    owner_directory.mkdir(mode=0o750, parents=True, exist_ok=True)
    digest = sha256()
    size_bytes = 0

    with TemporaryDirectory(dir=owner_directory) as temporary_directory:
        temporary_file = Path(temporary_directory) / "upload"
        with temporary_file.open("wb") as output:
            while chunk:
                size_bytes += len(chunk)
                if size_bytes > MAX_UPLOAD_BYTES:
                    raise UnsafeFileError(UPLOAD_TOO_LARGE_MESSAGE)
                digest.update(chunk)
                output.write(chunk)
                chunk = file.read(_SOURCE_CHUNK_SIZE)

        kind: ExamSourceKind = "pdf" if is_pdf else "docx"
        if kind == "docx":
            data = temporary_file.read_bytes()
            detected = detect_format(data)
            if detected == "xlsx":
                raise UnsupportedFormatError(XLSX_MESSAGE)
            if detected != "docx":
                raise UnsupportedFormatError(UNSUPPORTED_MESSAGE)
            try:
                _, _, _, archive = open_docx_parts(data)
            except (BadZipFile, RuntimeError, NotImplementedError) as exc:
                raise UnsafeFileError("Không mở được nội dung Word (.docx).") from exc
            archive.close()
        checksum = digest.hexdigest()
        destination = owner_directory / f"{checksum}.{kind}"
        with lock_source_storage(storage_root, owner_id):
            if not destination.is_file():
                # Tệp tạm cùng ổ đĩa, nên tên đích chỉ xuất hiện sau khi tệp đã ghi xong.
                try:
                    temporary_file.replace(destination)
                except PermissionError:
                    if not destination.is_file():
                        raise
            yield StoredSource(
                storage_path=destination.relative_to(storage_root).as_posix(),
                sha256=checksum,
                size_bytes=size_bytes,
                kind=kind,
            )


def resolve_owned_file(storage_root: Path, owner_id: int, relative_path: str) -> Path | None:
    """Đường dẫn tuyệt đối của tệp nếu nó nằm đúng thư mục của chủ sở hữu và còn trên đĩa."""
    owner_root = (storage_root / str(owner_id)).resolve()
    file_path = (storage_root / relative_path).resolve()
    if file_path.parent != owner_root or not file_path.is_file():
        return None
    return file_path
