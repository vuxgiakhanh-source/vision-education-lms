from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from starlette.concurrency import run_in_threadpool
from pydantic import PositiveInt

from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.database.database import DbSession, get_session_factory
from app.core.realtime import read_for_user
from ..transfer_batch import try_group

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .repository import TemporaryTransferRepository
from .schemas import (
    ConfirmChangedTransferRequest,
    ConfirmTemporaryTransferRequest,
    ConfirmTemporaryTransferResponse,
    PendingTemporaryTransfer,
    TemporaryTransferOptionsResponse,
)
from .service import TemporaryTransferConflict, TemporaryTransferService


temporary_transfer_router = APIRouter()


def get_temporary_transfer_service(
    db: DbSession,
) -> TemporaryTransferService:
    return TemporaryTransferService(TemporaryTransferRepository(db), ScheduleRepository(db))


def _without_pending(factory, ids):
    with factory() as db:
        return dict.fromkeys(TemporaryTransferRepository(db).without_pending(ids), True)


def _read_pending(factory, student_id):
    with factory() as db:
        return get_temporary_transfer_service(db).get_pending_confirmations(student_id)


@temporary_transfer_router.get("/schedule/temporary-transfers/pending")
async def get_pending_temporary_transfers(
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> list[PendingTemporaryTransfer]:
    student_id = require_student_access(identity)
    if await read_for_user(factory, _without_pending, student_id):
        return []
    try:
        return await run_in_threadpool(_read_pending, factory, student_id)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tài khoản chưa có hồ sơ học sinh") from exc


@temporary_transfer_router.put(
    "/schedule/temporary-transfers/{original_session_id}/reconfirm",
    status_code=status.HTTP_204_NO_CONTENT,
)
def reconfirm_temporary_transfer(
    original_session_id: PositiveInt,
    request: ConfirmChangedTransferRequest,
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[TemporaryTransferService, Depends(get_temporary_transfer_service)],
) -> None:
    try:
        service.confirm_changed_transfer(student_id, original_session_id, request)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Tài khoản chưa có hồ sơ học sinh") from exc
    except TemporaryTransferConflict as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT, exc.detail.model_dump(mode="json", exclude_none=True)
        ) from exc


@temporary_transfer_router.get(
    "/schedule/temporary-transfers/options", response_model=TemporaryTransferOptionsResponse
)
def get_temporary_transfer_options(
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[TemporaryTransferService, Depends(get_temporary_transfer_service)],
    makeup: bool = False,
) -> TemporaryTransferOptionsResponse:
    try:
        return service.get_options(student_id, makeup=makeup)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa có hồ sơ học sinh",
        ) from exc


def _move_group(factory, requests, original_id, current_id, target_id):
    with factory() as db:
        return get_temporary_transfer_service(db).confirm_group(requests, original_id, current_id, target_id)


def _move_one(factory, student_id, original_id, request):
    with factory() as db:
        return get_temporary_transfer_service(db).confirm_transfer(student_id, original_id, request)


@temporary_transfer_router.put(
    "/schedule/temporary-transfers/{original_session_id}",
    response_model=ConfirmTemporaryTransferResponse,
)
async def confirm_temporary_transfer(
    original_session_id: PositiveInt,
    request: ConfirmTemporaryTransferRequest,
    http_request: Request,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> ConfirmTemporaryTransferResponse:
    student_id = require_student_access(identity)
    http_request.state.login_id = student_id
    try:
        if not request.makeup:
            result = await try_group(factory, _move_group, student_id, request, original_session_id,
                                     request.expected_current_session_id, request.target_session_id)
            if result is not None:
                return result
        return await run_in_threadpool(_move_one, factory, student_id, original_session_id, request)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa có hồ sơ học sinh",
        ) from exc
    except TemporaryTransferConflict as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=exc.detail.model_dump(mode="json", exclude_none=True),
        ) from exc
