from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, Response, UploadFile, status

from app.core.config import settings
from app.core.dependencies import require_teacher_access
from app.database.database import DbSession

from .exceptions import SourceFileReadError, SourceFileNotFoundError, SourceFileUnavailableError
from .readers.safety import MAX_FILE_BYTES, UnsafeFileError, UnsupportedFormatError
from .repository import ExamImportRepository
from .schemas import DocxReviewResponse, ExamSourceUploadResponse, PdfReviewResponse
from .service import ExamImportService


exam_import_router = APIRouter(prefix="/teacher/exams/imports")


@exam_import_router.post(
    "/source-files",
    responses={
        status.HTTP_401_UNAUTHORIZED: {"description": "Phiên đăng nhập không hợp lệ."},
        status.HTTP_403_FORBIDDEN: {"description": "Tài khoản không có quyền tải đề."},
        status.HTTP_413_CONTENT_TOO_LARGE: {"description": "Tệp đề vượt quá 50 MiB."},
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {"description": "Tệp tải lên phải là PDF hoặc Word (.docx)."},
    },
)
def upload_exam_source_file(
    file: Annotated[UploadFile, File()],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    db: DbSession,
) -> ExamSourceUploadResponse:
    # Multipart đã được đọc ở đây. Mẫu Nginx giới hạn toàn bộ request ở 55 MiB trước FastAPI.
    if file.size is not None and file.size > MAX_FILE_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Tệp đề vượt quá giới hạn 50 MiB.")

    service = ExamImportService(ExamImportRepository(db), settings.exam_source_storage_root)
    try:
        source_file_id, kind = service.upload_source(teacher_id, file.filename, file.file)
    except UnsupportedFormatError as exc:
        raise HTTPException(status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, str(exc)) from exc
    except UnsafeFileError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return ExamSourceUploadResponse(source_file_id=source_file_id, kind=kind)


@exam_import_router.get("/source-files/{source_file_id}/review", response_model=PdfReviewResponse)
def get_pdf_review(
    source_file_id: Annotated[int, Path(gt=0)],
    response: Response,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    db: DbSession,
) -> dict:
    return _review_source(source_file_id, response, teacher_id, db, "pdf")


@exam_import_router.get("/source-files/{source_file_id}/docx-review", response_model=DocxReviewResponse)
def get_docx_review(
    source_file_id: Annotated[int, Path(gt=0)],
    response: Response,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    db: DbSession,
) -> dict:
    return _review_source(source_file_id, response, teacher_id, db, "docx")


@exam_import_router.get("/source-files/{source_file_id}/docx-image")
def get_docx_review_image(
    source_file_id: Annotated[int, Path(gt=0)],
    reference: Annotated[str, Query(max_length=512)],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    db: DbSession,
) -> Response:
    service = ExamImportService(ExamImportRepository(db), settings.exam_source_storage_root)
    try:
        image, media_type = service.read_docx_image(teacher_id, source_file_id, reference)
    except SourceFileNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except SourceFileReadError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    return Response(image, media_type=media_type, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})


def _review_source(source_file_id: int, response: Response, teacher_id: int, db: DbSession, kind: str) -> dict:
    response.headers["Cache-Control"] = "no-store"
    service = ExamImportService(ExamImportRepository(db), settings.exam_source_storage_root)
    try:
        return service.read_review(teacher_id, source_file_id, kind)
    except SourceFileNotFoundError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    except SourceFileReadError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    except SourceFileUnavailableError as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
