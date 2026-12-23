from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response, status

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService

from .exceptions import (
    InvalidPaperError,
    InvalidScoringError,
    PaperConflictError,
    PaperNotFoundError,
    ScoringLockedError,
)
from .repository import PaperRepository
from .schemas import (
    CreatePaperRequest,
    CreatePaperResponse,
    PaperResponse,
    PaperScoringResponse,
    PaperTopics,
    PaperTopicsRequest,
    UpdateExamAnswersRequest,
    ExamAnswersResponse,
    UpdatePaperAnswersRequest,
    UpdatePaperAnswersResponse,
    UpdatePaperScoringRequest,
)
from .service import PaperService

PaperRoute = mapped_error_route({
    PaperNotFoundError: status.HTTP_404_NOT_FOUND,
    PaperConflictError: status.HTTP_409_CONFLICT,
    ScoringLockedError: status.HTTP_409_CONFLICT,
    InvalidPaperError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    InvalidScoringError: status.HTTP_422_UNPROCESSABLE_CONTENT,
})

exam_papers_router = APIRouter(prefix="/teacher/exams/papers", route_class=PaperRoute)


exam_keys_router = APIRouter(prefix="/teacher/exams", route_class=PaperRoute)


def get_paper_service(db: DbSession) -> PaperService:
    return PaperService(PaperRepository(db), AttemptService(AttemptRepository(db)))


@exam_papers_router.post("", status_code=status.HTTP_201_CREATED)
def create_paper(
    request: CreatePaperRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> CreatePaperResponse:
    paper_id, missing = service.create(teacher_id, request)
    return CreatePaperResponse(paper_id=paper_id, missing=missing)


@exam_papers_router.post("/bank", status_code=status.HTTP_201_CREATED)
def save_in_bank(
    request: CreatePaperRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> CreatePaperResponse:
    paper_id, missing = service.create(teacher_id, request, bank_only=True)
    return CreatePaperResponse(paper_id=paper_id, missing=missing)


@exam_papers_router.get("/{paper_id}")
def get_paper(
    paper_id: Annotated[int, Path(gt=0)],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> PaperResponse:
    return service.get(teacher_id, paper_id)


@exam_papers_router.get("/{paper_id}/topics")
def read_topics(paper_id: Annotated[int, Path(gt=0)], response: Response,
                teacher_id: Annotated[int, Depends(require_teacher_access)],
                service: Annotated[PaperService, Depends(get_paper_service)]) -> PaperTopics:
    response.headers["Cache-Control"] = "private, no-store"
    return PaperTopics.model_validate(service.read_topics(teacher_id, paper_id))


@exam_papers_router.put("/{paper_id}/topics", status_code=204)
def save_topics(paper_id: Annotated[int, Path(gt=0)], request: PaperTopicsRequest,
                teacher_id: Annotated[int, Depends(require_teacher_access)],
                service: Annotated[PaperService, Depends(get_paper_service)]) -> None:
    service.save_topics(teacher_id, paper_id, request)


@exam_papers_router.put("/{paper_id}/answers")
def update_paper_answers(
    paper_id: Annotated[int, Path(gt=0)],
    request: UpdatePaperAnswersRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> UpdatePaperAnswersResponse:
    return service.update_answers(teacher_id, paper_id, request)


@exam_papers_router.get("/{paper_id}/scoring")
def get_paper_scoring(
    paper_id: Annotated[int, Path(gt=0)],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> PaperScoringResponse:
    return service.get_scoring(teacher_id, paper_id)


@exam_papers_router.put("/{paper_id}/scoring")
def update_paper_scoring(
    paper_id: Annotated[int, Path(gt=0)],
    request: UpdatePaperScoringRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> PaperScoringResponse:
    return service.update_scoring(teacher_id, paper_id, request)


@exam_keys_router.get("/{exam_id}/answer-key")
def read_exam_answers(
    exam_id: Annotated[int, Path(gt=0)], response: Response,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    assistant: Annotated[int | None, Depends(assigned_assistant)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> ExamAnswersResponse:
    response.headers["Cache-Control"] = "private, no-store"
    return service.exam_answers(teacher_id, assistant, exam_id)


@exam_keys_router.put("/{exam_id}/answer-key")
def update_exam_answers(
    exam_id: Annotated[int, Path(gt=0)], request: UpdateExamAnswersRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    assistant: Annotated[int | None, Depends(assigned_assistant)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> ExamAnswersResponse:
    return service.exam_answers(teacher_id, assistant, exam_id, request)
