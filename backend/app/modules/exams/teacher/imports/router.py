from typing import Annotated, Literal
from uuid import UUID

from app.core.config import settings
from app.core.dependencies import require_student_access, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.core.system_settings import options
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
from app.modules.exams.source_files.repository import (
    MAX_UPLOAD_BYTES,
    UPLOAD_TOO_LARGE_MESSAGE,
)
from app.modules.exams.source_files.safety import (
    UnsafeFileError,
    UnsupportedFormatError,
)
from app.modules.exams.teacher.exam_bank.service import DEFAULT_CATEGORIES
from app.modules.exams.teacher.papers.exceptions import (
    InvalidPaperError,
    PaperConflictError,
    PaperNotFoundError,
)
from app.modules.exams.teacher.papers.router import get_paper_service
from app.modules.exams.teacher.papers.schemas import CreatePaperResponse
from app.modules.exams.teacher.papers.service import PaperService
from app.modules.practice.student.preview import (
    WordCatalog,
    imported_paper,
    practice_sections,
)
from app.modules.practice.student.repository import StudentPracticeRepository
from app.modules.practice.student.schemas import PracticeTextEdits
from fastapi import (
    APIRouter,
    Body,
    Depends,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
    status,
)
from fastapi.responses import FileResponse
from starlette.datastructures import UploadFile

from .repository import ExamImportRepository
from .schemas import (
    DocxReviewResponse,
    ExamSourceInfo,
    ExamSourceUploadResponse,
    PdfReviewResponse,
)
from .service import (
    STAFF_UPLOAD_LIMIT,
    STUDENT_READER_SLOTS,
    STUDENT_UPLOAD_LIMIT,
    ExamImportService,
)

ImportRoute = mapped_error_route({
    InvalidPaperError: 422,
    PaperConflictError: 409,
    PaperNotFoundError: 404,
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

SourceFileId = Annotated[int, Path(gt=0)]


def get_import_service(db: DbSession) -> ExamImportService:
    return ExamImportService(ExamImportRepository(db), settings.exam_source_storage_root)


def get_student_import_service(db: DbSession) -> ExamImportService:
    return ExamImportService(
        ExamImportRepository(db), settings.exam_source_storage_root,
        reader_slots=STUDENT_READER_SLOTS, allow_pdf=False,
    )


def _import_router(prefix: str, access) -> APIRouter:
    router = APIRouter(prefix=prefix, route_class=ImportRoute)
    OwnerId = Annotated[int, Depends(access)]
    ImportService = Annotated[ExamImportService, Depends(
        get_student_import_service if access is require_student_access else get_import_service
    )]
    upload_limit = STUDENT_UPLOAD_LIMIT if access is require_student_access else STAFF_UPLOAD_LIMIT

    def admit_upload(owner_id: OwnerId, service: ImportService):
        wait = service.reserve_upload(owner_id, upload_limit)
        if wait:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                f"Bạn đã dùng hết {upload_limit} lượt tải đề trong 10 phút. Thử lại sau {wait} giây.",
                headers={"Retry-After": str(wait)},
            )

    async def admitted_file(request: Request, _: Annotated[None, Depends(admit_upload)]):
        # FastAPI's File() parses the body before authentication and admission.
        async with request.form(max_files=1, max_fields=0) as form:
            file = form.get("file")
            if not isinstance(file, UploadFile) or not file.filename:
                raise HTTPException(422, "Vui lòng chọn một tệp đề.")
            yield file

    @router.post(
        "/source-files",
        openapi_extra={"requestBody": {"required": True, "content": {"multipart/form-data": {"schema": {
            "type": "object", "required": ["file"], "properties": {"file": {"type": "string", "format": "binary"}},
        }}}}},
        responses={
            429: {"description": "Hết lượt tải đề. Retry-After cho biết số giây cần chờ."},
            status.HTTP_401_UNAUTHORIZED: {"description": "Phiên đăng nhập không hợp lệ."},
            status.HTTP_403_FORBIDDEN: {"description": "Tài khoản không có quyền tải đề."},
            status.HTTP_413_CONTENT_TOO_LARGE: {"description": UPLOAD_TOO_LARGE_MESSAGE},
            status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {"description": "Tệp tải lên phải là PDF hoặc Word (.docx)."},
        },
    )
    def upload_exam_source_file(
        file: Annotated[UploadFile, Depends(admitted_file, scope="function")],
        owner_id: OwnerId,
        service: ImportService,
    ) -> ExamSourceUploadResponse:
        # Nginx giới hạn toàn bộ request ở 55 MiB trước FastAPI.
        if file.size is not None and file.size > MAX_UPLOAD_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, UPLOAD_TOO_LARGE_MESSAGE)
        with service.repository.transaction():
            limit = options(service.repository.db).exam_mb
        if file.size is not None and file.size > limit * 1_000_000:
            raise HTTPException(413, f"Tệp đề vượt quá giới hạn {limit} MB.")
        source_file_id, kind = service.upload_source(owner_id, file.filename, file.file)
        return ExamSourceUploadResponse(source_file_id=source_file_id, kind=kind)


    @router.get("/source-files/{source_file_id}", response_model=ExamSourceInfo)
    def get_exam_source(
        source_file_id: SourceFileId, response: Response, owner_id: OwnerId, service: ImportService,
    ) -> ExamSourceInfo:
        response.headers["Cache-Control"] = "no-store"
        source, _ = service.get_source(owner_id, source_file_id)
        return source


    @router.get("/source-files/{source_file_id}/content")
    def get_exam_source_content(source_file_id: SourceFileId, owner_id: OwnerId, service: ImportService) -> FileResponse:
        source, path = service.get_source(owner_id, source_file_id)
        media_type = "application/pdf" if source.kind == "pdf" else (
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        )
        return FileResponse(
            path, media_type=media_type, filename=source.original_name,
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )


    @router.get(
        "/source-files/{source_file_id}/preview.pdf",
        responses={
            status.HTTP_422_UNPROCESSABLE_CONTENT: {"description": "LibreOffice không chuyển được tệp Word này."},
            status.HTTP_503_SERVICE_UNAVAILABLE: {
                "description": "Máy chủ chưa cài LibreOffice (preview_unavailable), đang bận (preview_busy) "
                               "hoặc chuyển quá lâu (preview_timeout).",
            },
        },
    )
    def get_docx_preview_pdf(source_file_id: SourceFileId, owner_id: OwnerId, service: ImportService) -> FileResponse:
        path = service.read_docx_preview(owner_id, source_file_id)
        return FileResponse(
            path, media_type="application/pdf",
            headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
        )


    @router.get("/source-files/{source_file_id}/review", response_model=dict if access is require_student_access else PdfReviewResponse)
    def get_pdf_review(
        db: DbSession, source_file_id: SourceFileId, response: Response, owner_id: OwnerId, service: ImportService,
    ) -> dict:
        response.headers["Cache-Control"] = "no-store"
        raw = service.read_review(owner_id, source_file_id, "pdf")
        if access is require_student_access:
            return {"sections": practice_sections(raw, "pdf"), "categories": _catalog(db).categories}
        return raw


    @router.get("/source-files/{source_file_id}/docx-review", response_model=dict if access is require_student_access else DocxReviewResponse)
    def get_docx_review(
        db: DbSession, source_file_id: SourceFileId, response: Response, owner_id: OwnerId, service: ImportService,
    ) -> dict:
        response.headers["Cache-Control"] = "no-store"
        raw = service.read_review(owner_id, source_file_id, "docx")
        if access is require_student_access:
            catalog = _catalog(db)
            return {"sections": practice_sections(raw, "docx", catalog=catalog), "categories": catalog.categories}
        return raw


    @router.get("/source-files/{source_file_id}/docx-image")
    def get_docx_review_image(
        source_file_id: SourceFileId,
        reference: Annotated[str, Query(max_length=512)],
        owner_id: OwnerId,
        service: ImportService,
    ) -> Response:
        image, media_type = service.read_docx_image(owner_id, source_file_id, reference)
        return Response(image, media_type=media_type, headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})

    return router


exam_import_router = _import_router("/teacher/exams/imports", require_teacher_access)
practice_import_router = _import_router("/student/practice/imports", require_student_access)

def _catalog(db):
    nodes, categories = StudentPracticeRepository(db).import_catalog()
    return WordCatalog(nodes, categories if categories is not None else DEFAULT_CATEGORIES)


@practice_import_router.get("/word-prompt")
def student_word_prompt(db: DbSession, response: Response, student_id: Annotated[int, Depends(require_student_access)]):
    response.headers["Cache-Control"] = "no-store"
    return {"prompt": _catalog(db).prompt()}


@practice_import_router.post("/source-files/{source_file_id}/save", status_code=201)
def save_imported_practice(
    db: DbSession,
    source_file_id: SourceFileId, kind: Literal["docx", "pdf"], exam: Annotated[int, Query(gt=0)],
    title: Annotated[str, Query(min_length=1, max_length=255)], client_key: UUID,
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[ExamImportService, Depends(get_student_import_service)],
    papers: Annotated[PaperService, Depends(get_paper_service)],
    grade: Annotated[int | None, Query(ge=10, le=12)] = None,
    category: Annotated[str | None, Query(min_length=1, max_length=50)] = None,
    text: Annotated[PracticeTextEdits | None, Body()] = None,
) -> CreatePaperResponse:
    raw = service.read_review(student_id, source_file_id, kind)
    request = imported_paper(raw, kind, source_file_id, exam, title, client_key,
                             catalog=_catalog(db) if kind == "docx" else None, edits=text.edits if text else None)
    labels = {k: v for k, v in {"grade": grade, "category": category}.items() if v is not None}
    paper_id, missing = papers.create(student_id, request, student_labels=labels or None)
    return CreatePaperResponse(paper_id=paper_id, missing=missing)
