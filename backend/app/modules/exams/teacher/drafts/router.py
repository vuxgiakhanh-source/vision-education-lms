from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, status

from app.core.config import settings
from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.exams.source_files.exceptions import SourceFileUnavailableError
from app.modules.exams.teacher.imports.repository import ExamImportRepository
from app.modules.exams.teacher.imports.service import ExamImportService
from app.modules.exams.teacher.papers.repository import PaperRepository

from .exceptions import (
    DraftConflictError,
    DraftGoneError,
    DraftNotFoundError,
    DraftSourceUnavailableError,
    ExamNotReadyError,
    InvalidDraftAudienceError,
    InvalidDraftFieldsError,
    PaperUnavailableError,
)
from .repository import ExamDraftRepository
from .schemas import (
    CreateExamDraftRequest,
    CreateExamDraftResponse,
    ExamAudienceOptions,
    ExamDraftResponse,
    PublishExamRequest,
    PublishExamResponse,
    UpdateExamDraftRequest,
)
from .service import ExamDraftService

DraftRoute = mapped_error_route({
    SourceFileUnavailableError: status.HTTP_503_SERVICE_UNAVAILABLE,
    DraftNotFoundError: status.HTTP_404_NOT_FOUND,
    DraftConflictError: status.HTTP_409_CONFLICT,
    DraftGoneError: status.HTTP_410_GONE,
    DraftSourceUnavailableError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    InvalidDraftAudienceError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    InvalidDraftFieldsError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    PaperUnavailableError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    ExamNotReadyError: status.HTTP_422_UNPROCESSABLE_CONTENT,
})

exam_drafts_router = APIRouter(prefix="/teacher/exams", route_class=DraftRoute)


def get_exam_draft_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> ExamDraftService:
    imports = ExamImportService(ExamImportRepository(db), settings.exam_source_storage_root)
    return ExamDraftService(ExamDraftRepository(db, assistant), PaperRepository(db), imports)


@exam_drafts_router.post("", status_code=status.HTTP_201_CREATED)
def create_exam_draft(
    request: CreateExamDraftRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> CreateExamDraftResponse:
    return CreateExamDraftResponse(exam_id=service.create_draft(teacher_id, request))


@exam_drafts_router.get("/drafts")
def list_exam_drafts(
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> list[ExamDraftResponse]:
    return service.list_drafts(teacher_id)


@exam_drafts_router.get("/drafts/by-key/{autosave_key}")
def get_exam_draft_by_autosave_key(
    autosave_key: UUID,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> ExamDraftResponse:
    return service.get_draft_by_autosave_key(teacher_id, str(autosave_key))


@exam_drafts_router.get("/audience-options")
def get_exam_audience_options(
    _teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> ExamAudienceOptions:
    return service.get_audience_options()


@exam_drafts_router.get("/{exam_id}")
def get_exam_draft(
    exam_id: Annotated[int, Path(gt=0)],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> ExamDraftResponse:
    return service.get_draft(teacher_id, exam_id)


@exam_drafts_router.put("/{exam_id}")
def update_exam_draft(
    exam_id: Annotated[int, Path(gt=0)],
    request: UpdateExamDraftRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> ExamDraftResponse:
    return service.update_draft(teacher_id, exam_id, request)


@exam_drafts_router.post("/{exam_id}/publish")
def publish_exam(
    exam_id: Annotated[int, Path(gt=0)],
    request: PublishExamRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> PublishExamResponse:
    return service.publish(teacher_id, exam_id, request)


@exam_drafts_router.delete("/{exam_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exam_draft(
    exam_id: Annotated[int, Path(gt=0)],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[ExamDraftService, Depends(get_exam_draft_service)],
) -> None:
    service.delete_draft(teacher_id, exam_id)
