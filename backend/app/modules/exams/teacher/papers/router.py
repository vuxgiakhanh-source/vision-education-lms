from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, status
from fastapi.routing import APIRoute

from app.core.dependencies import require_teacher_access
from app.database.database import DbSession

from .exceptions import InvalidPaperError, PaperConflictError, PaperLockedError, PaperNotFoundError
from .repository import PaperRepository
from .schemas import CreatePaperRequest, CreatePaperResponse, PaperResponse, UpdatePaperAnswersRequest
from .service import PaperService


class PaperRoute(APIRoute):
    def get_route_handler(self):
        handle = super().get_route_handler()

        async def handle_paper(request: Request):
            try:
                return await handle(request)
            except PaperNotFoundError as error:
                raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
            except (PaperConflictError, PaperLockedError) as error:
                raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error
            except InvalidPaperError as error:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error

        return handle_paper


exam_papers_router = APIRouter(prefix="/teacher/exams/papers", route_class=PaperRoute)


def get_paper_service(db: DbSession) -> PaperService:
    return PaperService(PaperRepository(db))


@exam_papers_router.post("", status_code=status.HTTP_201_CREATED)
def create_paper(
    request: CreatePaperRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> CreatePaperResponse:
    paper_id, missing = service.create(teacher_id, request)
    return CreatePaperResponse(paper_id=paper_id, missing=missing)


@exam_papers_router.get("/{paper_id}")
def get_paper(
    paper_id: Annotated[int, Path(gt=0)],
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> PaperResponse:
    return service.get(teacher_id, paper_id)


@exam_papers_router.put("/{paper_id}/answers")
def update_paper_answers(
    paper_id: Annotated[int, Path(gt=0)],
    request: UpdatePaperAnswersRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[PaperService, Depends(get_paper_service)],
) -> PaperResponse:
    return service.update_answers(teacher_id, paper_id, request)
