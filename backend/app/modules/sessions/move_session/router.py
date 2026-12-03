from typing import Annotated

from fastapi import APIRouter, Depends, Path, status

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from ..exceptions import (
    ScheduleChangeConflictError,
    SessionNotFoundError,
    SessionTimeChangedError,
)
from ..repository import ScheduleAdjustmentRepository
from .schemas import MoveSessionRequest
from .service import MoveSessionService


MoveSessionRoute = mapped_error_route({
    ScheduleChangeConflictError: status.HTTP_409_CONFLICT,
    SessionNotFoundError: status.HTTP_404_NOT_FOUND,
    SessionTimeChangedError: status.HTTP_409_CONFLICT,
})

move_session_router = APIRouter(route_class=MoveSessionRoute)


def get_move_session_service(db: DbSession) -> MoveSessionService:
    return MoveSessionService(ScheduleAdjustmentRepository(db))


@move_session_router.put("/{session_id}/move", status_code=status.HTTP_204_NO_CONTENT)
def confirm_move_session(
    session_id: Annotated[int, Path(gt=0)],
    request: MoveSessionRequest,
    teacher_id: Annotated[int, Depends(require_teacher_access)],
    service: Annotated[MoveSessionService, Depends(get_move_session_service)],
) -> None:
    service.move_session(teacher_id, session_id, request)
