from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, Response, UploadFile, status
from fastapi.responses import FileResponse

from app.core.config import settings
from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.exams.source_files.exceptions import (
    OfficeConversionFailed,
    OfficeConverterBusy,
    OfficeConverterTimeout,
    OfficeConverterUnavailable,
    SourceFileNotFoundError,
    SourceFileReadError,
    SourceFileUnavailableError,
)
from app.modules.exams.source_files.repository import MAX_UPLOAD_BYTES, UPLOAD_TOO_LARGE_MESSAGE
from app.modules.exams.source_files.safety import UnsafeFileError, UnsupportedFormatError

from .repository import ExamImportRepository
from .schemas import DocxReviewResponse, ExamSourceInfo, ExamSourceUploadResponse, PdfReviewResponse
from .service import ExamImportService

ImportRoute = mapped_error_route({
    SourceFileNotFoundError: status.HTTP_404_NOT_FOUND,
    UnsupportedFormatError: status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
    UnsafeFileError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    SourceFileReadError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    SourceFileUnavailableError: status.HTTP_503_SERVICE_UNAVAILABLE,
    # Bộ chuyển đổi Word/ảnh WMF (LibreOffice): detail {"code", "message"} để giao diện chọn cách xử lý.
    OfficeConverterUnavailable: status.HTTP_503_SERVICE_UNAVAILABLE,
    OfficeConverterBusy: status.HTTP_503_SERVICE_UNAVAILABLE,
    OfficeConverterTimeout: status.HTTP_503_SERVICE_UNAVAILABLE,
    OfficeConversionFailed: status.HTTP_422_UNPROCESSABLE_CONTENT,
})

exam_import_router = APIRouter(prefix="/teacher/exams/imports", route_class=ImportRoute)

TeacherId = Annotated[int, Depends(require_teacher_access)]
SourceFileId = Annotated[int, Path(gt=0)]


def get_import_service(db: DbSession) -> ExamImportService:
    return ExamImportService(ExamImportRepository(db), settings.exam_source_storage_root)


ImportService = Annotated[ExamImportService, Depends(get_import_service)]


@exam_import_router.post(
    "/source-files",
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "Phiên đăng nhập không hợp lệ."},
        status.HTTP_403_FORBIDDEN: {"description": "Tài khoản không có quyền tải đề."},
        status.HTTP_413_CONTENT_TOO_LARGE: {"description": UPLOAD_TOO_LARGE_MESSAGE},
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {"description": "Tệp tải lên phải là PDF hoặc Word (.docx)."},
    },
)
def upload_exam_source_file(
    file: Annotated[UploadFile, File()],
    teacher_id: TeacherId,
    service: ImportService,
) -> ExamSourceUploadResponse:
    # Multipart đã được đọc ở đây. Mẫu Nginx giới hạn toàn bộ request ở 55 MiB trước FastAPI.
    if file.size is not None and file.size > MAX_UPLOAD_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, UPLOAD_TOO_LARGE_MESSAGE)
    source_file_id, kind = service.upload_source(teacher_id, file.filename, file.file)
    return ExamSourceUploadResponse(source_file_id=source_file_id, kind=kind)


@exam_import_router.get("/source-files/{source_file_id}", response_model=ExamSourceInfo)
def get_exam_source(
    source_file_id: SourceFileId, response: Response, teacher_id: TeacherId, service: ImportService,
) -> ExamSourceInfo:
    response.headers["Cache-Control"] = "no-store"
    source, _ = service.get_source(teacher_id, source_file_id)
    return source


@exam_import_router.get("/source-files/{source_file_id}/content")
def get_exam_source_content(source_file_id: SourceFileId, teacher_id: TeacherId, service: ImportService) -> FileResponse:
    source, path = service.get_source(teacher_id, source_file_id)
    media_type = "application/pdf" if source.kind == "pdf" else (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    )
    return FileResponse(
        path, media_type=media_type, filename=source.original_name,
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@exam_import_router.get(
    "/source-files/{source_file_id}/preview.pdf",
    responses={
        status.HTTP_422_UNPROCESSABLE_CONTENT: {"description": "LibreOffice không chuyển được tệp Word này."},
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "description": "Máy chủ chưa cài LibreOffice (preview_unavailable), đang bận (preview_busy) "
                           "hoặc chuyển quá lâu (preview_timeout).",
        },
    },
)
def get_docx_preview_pdf(source_file_id: SourceFileId, teacher_id: TeacherId, service: ImportService) -> FileResponse:
    path = service.read_docx_preview(teacher_id, source_file_id)
    return FileResponse(
        path, media_type="application/pdf",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@exam_import_router.get("/source-files/{source_file_id}/review", response_model=PdfReviewResponse)
def get_pdf_review(
    source_file_id: SourceFileId, response: Response, teacher_id: TeacherId, service: ImportService,
) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return service.read_review(teacher_id, source_file_id, "pdf")


@exam_import_router.get("/source-files/{source_file_id}/docx-review", response_model=DocxReviewResponse)
def get_docx_review(
    source_file_id: SourceFileId, response: Response, teacher_id: TeacherId, service: ImportService,
) -> dict:
    response.headers["Cache-Control"] = "no-store"
    return service.read_review(teacher_id, source_file_id, "docx")


@exam_import_router.get("/source-files/{source_file_id}/docx-image")
def get_docx_review_image(
    source_file_id: SourceFileId,
    reference: Annotated[str, Query(max_length=512)],
    teacher_id: TeacherId,
    service: ImportService,
) -> Response:
    image, media_type = service.read_docx_image(teacher_id, source_file_id, reference)
    return Response(image, media_type=media_type, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})
