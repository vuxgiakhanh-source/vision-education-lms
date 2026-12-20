import asyncio
from typing import Annotated
from weakref import WeakValueDictionary

from fastapi import APIRouter, Depends, HTTPException, Request, status
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.database.database import DbSession, get_session_factory
from ..transfer_batch import try_group

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .repository import PermanentTransferRepository
from .schemas import (
    ConfirmPermanentTransferRequest,
    ConfirmPermanentTransferResponse,
    PermanentTransferOptionsResponse,
)
from .service import PermanentTransferConflict, PermanentTransferService


permanent_transfer_router = APIRouter(prefix="/schedule/permanent-transfers")
_destinations: WeakValueDictionary[tuple, asyncio.Semaphore] = WeakValueDictionary()


def get_permanent_transfer_service(
    db: DbSession,
) -> PermanentTransferService:
    return PermanentTransferService(PermanentTransferRepository(db), ScheduleRepository(db))


@permanent_transfer_router.get("/options")
def get_permanent_transfer_options(
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[PermanentTransferService, Depends(get_permanent_transfer_service)],
) -> PermanentTransferOptionsResponse:
    try:
        return service.get_options(student_id)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa có hồ sơ học sinh",
        ) from exc


def _move_group(factory, requests, target_id):
    with factory() as db:
        return get_permanent_transfer_service(db).confirm_group(requests, target_id)


def _move_one(factory, student_id, request):
    with factory() as db:
        return get_permanent_transfer_service(db).confirm_transfer(student_id, request)


@permanent_transfer_router.post("")
async def confirm_permanent_transfer(
    request: ConfirmPermanentTransferRequest,
    http_request: Request,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> ConfirmPermanentTransferResponse:
    student_id = require_student_access(identity)
    http_request.state.login_id = student_id
    try:
        result = await try_group(factory, _move_group, student_id, request, request.target_class_id)
        if result is not None:
            return result
        # Queue before checking out a connection. MySQL still enforces capacity
        # across workers. Allow two contenders so one can prepare the next move.
        key = asyncio.get_running_loop(), request.target_class_id
        gate = _destinations.setdefault(key, asyncio.Semaphore(2))
        async with gate:
            return await run_in_threadpool(_move_one, factory, student_id, request)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa có hồ sơ học sinh",
        ) from exc
    except PermanentTransferConflict as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=exc.detail.model_dump(mode="json"),
        ) from exc
