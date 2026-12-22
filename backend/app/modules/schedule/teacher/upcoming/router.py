from typing import Annotated

from fastapi import APIRouter, Depends

from app.core.dependencies import assigned_assistant
from app.database.database import DbSession
from app.modules.sessions.teacher.repository import TeachingSessionRepository
from app.modules.sessions.teacher.schemas import TeachingSessionResponse

from .service import TeacherUpcomingSessionService

teacher_upcoming_router = APIRouter()


def get_teacher_upcoming_service(
    db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)],
) -> TeacherUpcomingSessionService:
    return TeacherUpcomingSessionService(TeachingSessionRepository(db, assistant))


@teacher_upcoming_router.get("/schedule/upcoming")
def get_upcoming_session(
    service: Annotated[TeacherUpcomingSessionService, Depends(get_teacher_upcoming_service)],
) -> TeachingSessionResponse | None:
    return service.get_upcoming_session()
