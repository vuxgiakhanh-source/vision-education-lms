import json
import subprocess
import sys
from pathlib import Path, PurePosixPath, PureWindowsPath
from threading import BoundedSemaphore
from typing import BinaryIO
from zipfile import BadZipFile, ZipFile

from sqlalchemy.exc import IntegrityError

from app.core.clock import center_local_now
from app.models.exam_source import ExamSourceFile

from .exceptions import SourceFileNotFoundError, SourceFileReadError, SourceFileUnavailableError
from .readers.safety import MAX_COMPRESSION_RATIO, MAX_FILE_BYTES, UnsafeFileError
from .repository import ExamImportRepository
from .schemas import ExamSourceKind
from .storage import resolve_owned_file, save_source


_BACKEND_ROOT = Path(__file__).resolve().parents[4]
_READER_SLOTS = BoundedSemaphore(2)
_READER_TIMEOUT = 25
_MAX_PREVIEW_IMAGE_BYTES = 8 * 1024 * 1024
_PREVIEW_IMAGE_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
    ".webp": "image/webp",
}


class ExamImportService:
    def __init__(self, repository: ExamImportRepository, storage_root: Path) -> None:
        self.repository = repository
        self.storage_root = storage_root

    def upload_source(self, owner_id: int, original_name: str | None, file: BinaryIO) -> tuple[int, ExamSourceKind]:
        filename = PureWindowsPath(original_name or "").name.strip()
        if len(filename) > 255 or "\x00" in filename:
            raise UnsafeFileError("Tên tệp đề không hợp lệ.")

        stored = save_source(file, self.storage_root, owner_id)
        try:
            with self.repository.transaction():
                existing_id = self.repository.get_source_file_id(owner_id, stored.sha256)
                if existing_id is not None:
                    return existing_id, stored.kind

                source_id = self.repository.add_source_file(ExamSourceFile(
                    owner_id=owner_id,
                    kind=stored.kind,
                    original_name=filename or f"de-thi.{stored.kind}",
                    sha256=stored.sha256,
                    size_bytes=stored.size_bytes,
                    storage_path=stored.storage_path,
                    created_at=center_local_now(),
                ))
                return source_id, stored.kind
        except IntegrityError:
            # Hai lượt tải có thể cùng đọc thấy chưa có hàng trước khi một lượt INSERT thành công.
            with self.repository.transaction():
                existing_id = self.repository.get_source_file_id(owner_id, stored.sha256)
                if existing_id is not None:
                    return existing_id, stored.kind
            raise

    def _get_source_path(self, owner_id: int, source_file_id: int, kind: str) -> Path:
        relative_path = self.repository.find_source_path(owner_id, source_file_id, kind)
        file_path = resolve_owned_file(self.storage_root, owner_id, relative_path) if relative_path else None
        if file_path is None:
            raise SourceFileNotFoundError("Không tìm thấy tệp đề.")
        return file_path

    def read_review(self, owner_id: int, source_file_id: int, kind: str) -> dict:
        file_path = self._get_source_path(owner_id, source_file_id, kind)
        if not _READER_SLOTS.acquire(blocking=False):
            raise SourceFileUnavailableError("Bộ đọc đề đang bận. Hãy thử lại.")
        try:
            if file_path.stat().st_size > MAX_FILE_BYTES:
                raise SourceFileReadError("Tệp vượt quá giới hạn 50 MiB.")
            result = subprocess.run(
                [sys.executable, "-m", "app.modules.exams.imports.readers", str(file_path), "--json"],
                cwd=_BACKEND_ROOT,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                encoding="utf-8",
                timeout=_READER_TIMEOUT,
                check=True,
            )
            return json.loads(result.stdout)
        except subprocess.TimeoutExpired as exc:
            raise SourceFileUnavailableError("Tệp đề đọc quá lâu. Hãy thử lại.") from exc
        except subprocess.CalledProcessError as exc:
            raise SourceFileReadError("Không đọc được câu hỏi từ tệp đề.") from exc
        except FileNotFoundError as exc:
            if not file_path.is_file():
                raise SourceFileNotFoundError("Không tìm thấy tệp đề.") from exc
            raise
        finally:
            _READER_SLOTS.release()

    def read_docx_image(self, owner_id: int, source_file_id: int, reference: str) -> tuple[bytes, str]:
        asset = PurePosixPath(reference)
        media_type = _PREVIEW_IMAGE_TYPES.get(asset.suffix.lower())
        if asset.parent != PurePosixPath("word/media") or media_type is None or asset.as_posix() != reference:
            raise SourceFileNotFoundError("Không tìm thấy ảnh Word.")
        file_path = self._get_source_path(owner_id, source_file_id, "docx")
        try:
            with ZipFile(file_path) as archive:
                info = archive.getinfo(reference)
                if (info.file_size > _MAX_PREVIEW_IMAGE_BYTES
                        or info.file_size > MAX_COMPRESSION_RATIO * max(info.compress_size, 1)):
                    raise SourceFileReadError("Ảnh Word quá lớn để xem trước.")
                with archive.open(info) as image:
                    return image.read(_MAX_PREVIEW_IMAGE_BYTES), media_type
        except (FileNotFoundError, KeyError, BadZipFile, RuntimeError, NotImplementedError) as exc:
            raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc
