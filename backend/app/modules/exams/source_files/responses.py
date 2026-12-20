"""Trả tệp và ảnh đề cho học sinh (phòng thi, phòng luyện): không cache, sau Nginx thì giao cho Nginx gửi tệp."""

from pathlib import Path

from fastapi.responses import FileResponse, Response

from app.core.config import settings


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
