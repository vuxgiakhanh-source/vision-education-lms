from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response, status

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import (
    InvalidScheduleChangeError,
    ScheduleChangeConflictError,
    SessionNotFoundError,
    SessionTimeChangedError,
    SessionTopicChangedError,
)
from .repository import ScheduleAdjustmentRepository, TeachingSessionRepository
from .schemas import (
    CancelledSessionResponse,
    CancelSessionRequest,
    CancelSessionResponse,
    ChangeFixedSlotRequest,
    ChangeFixedSlotResponse,
    MakeupSessionRequest,
    MakeupSessionResponse,
    MoveSessionRequest,
    SwapSessionsRequest,
    TeachingSessionResponse,
    UpdateSessionTopicRequest,
)
from .service import SessionAdjustmentService, TeachingSessionService

SessionRoute = mapped_error_route({
    InvalidScheduleChangeError: status.HTTP_422_UNPROCESSABLE_CONTENT,
    ScheduleChangeConflictError: status.HTTP_409_CONFLICT,
    SessionNotFoundError: status.HTTP_404_NOT_FOUND,
    SessionTimeChangedError: status.HTTP_409_CONFLICT,
    SessionTopicChangedError: status.HTTP_409_CONFLICT,
})

teaching_session_router = APIRouter(
    prefix="/teacher/sessions",
    route_class=SessionRoute,
    dependencies=[Depends(require_teacher_access)],
)


def get_teaching_session_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> TeachingSessionService:
    return TeachingSessionService(TeachingSessionRepository(db, assistant))


def get_adjustment_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> SessionAdjustmentService:
    # Trợ giảng điều chỉnh lịch lớp mình phụ trách như giáo viên (người dùng chốt 23/12).
    return SessionAdjustmentService(ScheduleAdjustmentRepository(db, assistant))


TeacherId = Annotated[int, Depends(require_teacher_access)]
SessionId = Annotated[int, Path(gt=0)]
Adjustments = Annotated[SessionAdjustmentService, Depends(get_adjustment_service)]
Sessions = Annotated[TeachingSessionService, Depends(get_teaching_session_service)]


# Khai báo trước "/{session_id}" để "cancelled" không bị hiểu là ID buổi.
@teaching_session_router.get("/cancelled")
def list_cancelled_sessions(class_id: Annotated[int, Query(gt=0)], service: Adjustments) -> list[CancelledSessionResponse]:
    return service.list_cancelled(class_id)


@teaching_session_router.get("/{session_id}")
def get_session(session_id: SessionId, service: Sessions, response: Response) -> TeachingSessionResponse:
    response.headers["Cache-Control"] = "no-store"
    return service.get_session_detail(session_id)


@teaching_session_router.put("/{session_id}/topic", status_code=status.HTTP_204_NO_CONTENT)
def update_session_topic(teacher: TeacherId, session_id: SessionId, request: UpdateSessionTopicRequest,
                         db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> None:
    # Sửa nội dung theo lớp mình phụ trách, không theo ca đang trực như khi xem buổi.
    TeachingSessionService(TeachingSessionRepository(db, assistant)).update_topic(session_id, request, teacher)


@teaching_session_router.put("/{session_id}/move", status_code=status.HTTP_204_NO_CONTENT)
def confirm_move_session(session_id: SessionId, request: MoveSessionRequest, teacher_id: TeacherId, service: Adjustments) -> None:
    service.move_session(teacher_id, session_id, request)


@teaching_session_router.put("/{session_id}/swap", status_code=status.HTTP_204_NO_CONTENT)
def confirm_swap_sessions(session_id: SessionId, request: SwapSessionsRequest, teacher_id: TeacherId, service: Adjustments) -> None:
    service.swap_sessions(teacher_id, session_id, request)


@teaching_session_router.put("/{session_id}/fixed-slot")
def change_fixed_slot(session_id: SessionId, request: ChangeFixedSlotRequest, teacher_id: TeacherId,
                      service: Adjustments) -> ChangeFixedSlotResponse:
    return service.change_fixed_slot(teacher_id, session_id, request)


@teaching_session_router.put("/{session_id}/cancel")
def cancel_session(session_id: SessionId, request: CancelSessionRequest, teacher_id: TeacherId,
                   service: Adjustments) -> CancelSessionResponse:
    return service.cancel_session(teacher_id, session_id, request)


@teaching_session_router.post("/{session_id}/makeup")
def add_makeup_session(session_id: SessionId, request: MakeupSessionRequest, teacher_id: TeacherId,
                       service: Adjustments) -> MakeupSessionResponse:
    return service.add_makeup(teacher_id, session_id, request)
