from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.exams.teacher.papers.router import get_paper_service
from app.modules.exams.teacher.papers.schemas import CreatePaperResponse
from app.modules.exams.teacher.papers.service import PaperService

from .exceptions import QuestionConflict
from .repository import QuestionRepository
from .schemas import CreateBankPaper, Question, SavedQuestion
from .service import QuestionService

router = APIRouter(prefix="/teacher/questions", route_class=mapped_error_route({QuestionConflict: 409}))
Owner = Annotated[int, Depends(require_teacher_access)]


@router.get("")
def questions(owner: Owner, db: DbSession, response: Response) -> list[SavedQuestion]:
    response.headers["Cache-Control"] = "no-store"
    return QuestionService(QuestionRepository(db)).questions(owner)


@router.put("/{question_id}")
def save(question_id: UUID, question: Question, owner: Owner, db: DbSession) -> SavedQuestion:
    return QuestionService(QuestionRepository(db)).save(owner, str(question_id), question)


@router.post("/papers", status_code=201)
def create_bank_paper(request: CreateBankPaper, owner: Owner, db: DbSession,
                      papers: Annotated[PaperService, Depends(get_paper_service)]) -> CreatePaperResponse:
    return QuestionService(QuestionRepository(db)).create_paper(owner, request, papers)


@router.delete("/{question_id}", status_code=204)
def delete_question(question_id: UUID, version: Annotated[int, Query(ge=1)], owner: Owner, db: DbSession) -> None:
    QuestionService(QuestionRepository(db)).delete(owner, str(question_id), version)
