from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Response

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import QuestionConflict
from .repository import QuestionRepository
from .schemas import Question, SavedQuestion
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
