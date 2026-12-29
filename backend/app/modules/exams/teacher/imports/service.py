import json
import math
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path, PureWindowsPath
from threading import BoundedSemaphore
from typing import BinaryIO

from app.core.clock import center_local_now
from app.models.exam_source import ExamSourceFile
from app.modules.exams.source_files.docx_images import docx_image_type, read_docx_image
from app.modules.exams.source_files.docx_preview import docx_preview_pdf
from app.modules.exams.source_files.exceptions import (
    SourceFileNotFoundError,
    SourceFileReadError,
    SourceFileUnavailableError,
)
from app.modules.exams.source_files.libreoffice import derived_root, source_digest
from app.modules.exams.source_files.repository import (
    StoredSource,
    resolve_owned_file,
    save_source,
)
from app.modules.exams.source_files.safety import MAX_FILE_BYTES, UnsafeFileError
from sqlalchemy.exc import IntegrityError

from .repository import ExamImportRepository
from .schemas import ExamSourceInfo, ExamSourceKind

_BACKEND_ROOT = Path(__file__).resolve().parents[5]
_READER_SLOTS = BoundedSemaphore(2)
# Học sinh tự tải đề Tự luyện đọc bằng chỗ riêng: học sinh bấm xem trước liên tục không làm giáo viên báo "đang bận".
STUDENT_READER_SLOTS = BoundedSemaphore(2)
# A publish must still be possible when both interactive review slots are busy.
_PUBLISH_SLOT = BoundedSemaphore(1)
_READER_TIMEOUT = 25
UPLOAD_WINDOW = timedelta(minutes=10)
STUDENT_UPLOAD_LIMIT = 10
STAFF_UPLOAD_LIMIT = 30


class ExamImportService:
    def __init__(
        self, repository: ExamImportRepository, storage_root: Path, *,
        reader_slots: BoundedSemaphore = _READER_SLOTS, allow_pdf: bool = True,
    ) -> None:
        self.repository = repository
        self.storage_root = storage_root
        self.reader_slots = reader_slots
        self.allow_pdf = allow_pdf

    def reserve_upload(self, owner_id: int, limit: int) -> int:
        """Commit before reading multipart. Rejected retries never extend the wait."""
        with self.repository.transaction():
            row = self.repository.lock_upload_window(owner_id)
            now = center_local_now()
            recent = sorted(at for at in map(datetime.fromisoformat, row.attempts) if at > now - UPLOAD_WINDOW)
            if len(recent) >= limit:
                return math.ceil((recent[-limit] + UPLOAD_WINDOW - now).total_seconds())
            row.attempts = [at.isoformat() for at in recent] + [now.isoformat()]
            return 0

    def upload_source(self, owner_id: int, original_name: str | None, file: BinaryIO) -> tuple[int, ExamSourceKind]:
        filename = PureWindowsPath(original_name or "").name.strip()
        if len(filename) > 255 or "\x00" in filename:
            raise UnsafeFileError("Tên tệp đề không hợp lệ.")

        with save_source(file, self.storage_root, owner_id, allow_pdf=self.allow_pdf) as stored:
            return self._store_source(owner_id, filename, stored)

    def _store_source(self, owner_id: int, filename: str, stored: StoredSource) -> tuple[int, ExamSourceKind]:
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

    def get_source(self, owner_id: int, source_file_id: int) -> tuple[ExamSourceInfo, Path]:
        row = self.repository.find_source(owner_id, source_file_id)
        if row is None or row.kind not in ("pdf", "docx"):
            raise SourceFileNotFoundError("Không tìm thấy tệp đề.")
        path = resolve_owned_file(self.storage_root, owner_id, row.storage_path)
        if path is None:
            raise SourceFileNotFoundError("Không tìm thấy tệp đề.")
        info = ExamSourceInfo(
            source_file_id=source_file_id, kind=row.kind, original_name=row.original_name, size_bytes=row.size_bytes,
        )
        return info, path

    def _get_source_path(self, owner_id: int, source_file_id: int, kind: str) -> Path:
        relative_path = self.repository.find_source_path(owner_id, source_file_id, kind)
        file_path = resolve_owned_file(self.storage_root, owner_id, relative_path) if relative_path else None
        if file_path is None:
            raise SourceFileNotFoundError("Không tìm thấy tệp đề.")
        return file_path

    def pdf_page_count(self, owner_id: int, source_file_id: int) -> int:
        path = self._get_source_path(owner_id, source_file_id, "pdf")
        if not _PUBLISH_SLOT.acquire(timeout=1):
            raise SourceFileUnavailableError("Bộ đọc đề đang bận. Hãy thử lại.")
        try:
            if path.stat().st_size > MAX_FILE_BYTES:
                raise SourceFileReadError("PDF vượt giới hạn 50 MiB.")
            result = subprocess.run(
                [sys.executable, str(Path(__file__).with_name("readers") / "check_pdf.py"), str(path)],
                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                timeout=_READER_TIMEOUT, check=True,
            )
            return int(result.stdout)
        except subprocess.TimeoutExpired as exc:
            raise SourceFileUnavailableError("Đọc PDF quá lâu. Hãy kiểm tra tệp và thử lại.") from exc
        except (OSError, subprocess.CalledProcessError, ValueError) as exc:
            raise SourceFileReadError("Không đọc được đề. Hãy dùng PDF không mật khẩu, có 1–200 trang.") from exc
        finally:
            _PUBLISH_SLOT.release()

    def read_review(self, owner_id: int, source_file_id: int, kind: str) -> dict:
        file_path = self._get_source_path(owner_id, source_file_id, kind)
        if not self.reader_slots.acquire(blocking=False):
            raise SourceFileUnavailableError("Bộ đọc đề đang bận. Hãy thử lại.")
        try:
            if file_path.stat().st_size > MAX_FILE_BYTES:
                raise SourceFileReadError("Tệp vượt quá giới hạn 50 MiB.")
            result = subprocess.run(
                [sys.executable, "-m", "app.modules.exams.teacher.imports.readers", str(file_path), "--json"],
                cwd=_BACKEND_ROOT,
                stdin=subprocess.DEVNULL,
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
            self.reader_slots.release()

    def read_docx_image(self, owner_id: int, source_file_id: int, reference: str) -> tuple[bytes, str]:
        if docx_image_type(reference) is None:
            raise SourceFileNotFoundError("Không tìm thấy ảnh Word.")
        file_path = self._get_source_path(owner_id, source_file_id, "docx")
        return read_docx_image(file_path, reference, derived_root(self.storage_root))

    def read_docx_preview(self, owner_id: int, source_file_id: int) -> Path:
        """PDF xem trước của tệp Word (LibreOffice dựng, lưu đệm theo sha256 của tệp)."""
        file_path = self._get_source_path(owner_id, source_file_id, "docx")
        return docx_preview_pdf(file_path, source_digest(file_path), derived_root(self.storage_root))
