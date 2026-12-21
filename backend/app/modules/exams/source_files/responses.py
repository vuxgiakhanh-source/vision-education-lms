"""Trả tệp và ảnh đề cho học sinh (phòng thi, phòng luyện): không cache, sau Nginx thì giao cho Nginx gửi tệp."""

import re
from compression import zstd
from functools import lru_cache
from pathlib import Path
from threading import BoundedSemaphore

from fastapi import Request
from fastapi.responses import FileResponse, Response

from app.core.config import settings


def accepts_zstd(request: Request) -> bool:
    if "range" in request.headers:
        return False
    return any(
        re.fullmatch(r"zstd(?:\s*;\s*q\s*=\s*1(?:\.0{0,3})?)?", item.strip(), re.I)
        for header in request.headers.getlist("accept-encoding") for item in header.split(",")
    )


_encoders = BoundedSemaphore(2)


@lru_cache(maxsize=8)
def _encode_pdf(path: Path, size: int, inode: int, modified_ns: int, changed_ns: int) -> bytes | None:
    # Cache only the representation of a file, never a student's authorization or response.
    # At most 8 x 2 MiB retained per worker. Skip already compressed scans on later reads.
    with _encoders, path.open("rb") as source:
        raw = source.read(size + 1)
        if len(raw) != size:
            return None
        encoded = zstd.compress(raw, level=3)
        return encoded if len(encoded) <= min(2 * 1024 * 1024, size * 9 // 10) else None


def compressed_pdf(path: Path) -> bytes | None:
    """Encode only after the caller has checked this student's right to the file."""
    try:
        path = path.resolve()
        if not path.is_relative_to(settings.exam_source_storage_root.resolve()):
            return None
        stat = path.stat()
        if not 64 * 1024 <= stat.st_size <= 16 * 1024 * 1024:
            return None
        return _encode_pdf(path, stat.st_size, stat.st_ino, stat.st_mtime_ns, stat.st_ctime_ns)
    except (OSError, zstd.ZstdError):
        return None


def pdf_response(path: Path) -> Response:
    headers = {"Cache-Control": "private, no-store"}
    if settings.exam_file_accel_prefix:
        # Sau Nginx: chỉ trả đường dẫn nội bộ tương đối với thư mục lưu đề, Nginx tự gửi tệp
        # (deploy/nginx/lms.conf, mục /protected-exams/). Tiến trình Python không giữ kết nối trong lúc truyền.
        relative = path.resolve().relative_to(settings.exam_source_storage_root.resolve()).as_posix()
        accel = f"{settings.exam_file_accel_prefix}{relative}"
        return Response(media_type="application/pdf", headers={**headers, "X-Accel-Redirect": accel})
    return FileResponse(path, media_type="application/pdf", headers=headers)


def image_response(data: bytes, media_type: str) -> Response:
    return Response(data, media_type=media_type, headers={
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })
