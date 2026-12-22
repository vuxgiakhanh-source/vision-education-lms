import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import (
    LoginIdentity,
    live_identity,
    login_claims,
    read_login_accounts,
    require_student_access,
    security,
    validate_login,
)
from app.core.http_errors import mapped_error_route
from app.core.realtime import notify_change, read_for_user
from app.database.database import DbSession, get_session_factory
from app.modules.classes.teacher.attendance.repository import (
    TeacherAttendanceRepository,
)
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.schedule.student.repository import ScheduleRepository
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)

from .exceptions import StudentCheckInConflict
from .repository import StudentAttendanceRepository
from .schemas import (
    AttendanceOverview,
    StudentAttendanceResponse,
    StudentAttendanceTotals,
)
from .service import StudentAttendanceService

student_attendance_router = APIRouter(
    prefix="/student/attendance",
    route_class=mapped_error_route({StudentCheckInConflict: status.HTTP_409_CONFLICT}),
)


def get_student_attendance_service(db: DbSession) -> StudentAttendanceService:
    return StudentAttendanceService(
        StudentAttendanceRepository(db), ScheduleRepository(db),
        TeacherAttendanceService(TeacherAttendanceRepository(db), TemporaryTransferRepository(db)),
    )


def _read_one_current(factory, student_id):
    with factory() as db:
        return get_student_attendance_service(db).get_current(student_id)


def _read_current(factory, ids):
    with factory() as db:
        return get_student_attendance_service(db).current_group(ids)


@student_attendance_router.get("/current")
async def get_current(identity: Annotated[LoginIdentity, Depends(live_identity)],
                      response: Response, factory=Depends(get_session_factory)) -> StudentAttendanceResponse:
    student_id = require_student_access(identity)
    response.headers["Cache-Control"] = "no-store"
    result = await read_for_user(factory, _read_current, student_id)
    if result is not None:
        return result
    return await run_in_threadpool(_read_one_current, factory, student_id)


def _read_totals(factory, ids):
    with factory() as db:
        return get_student_attendance_service(db).get_totals(ids)


def _read_overviews(factory, ids):
    with factory() as db:
        service = get_student_attendance_service(db)
        current = service.current_group(ids)
        if not current:
            return {}
        totals = service.get_totals(set(current))
        return {uid: AttendanceOverview(server_now=data.server_now, lesson=data.lesson, totals=totals[uid])
                for uid, data in current.items()}


def _read_one_overview(factory, uid):
    with factory() as db:
        service = get_student_attendance_service(db)
        current = service.get_current(uid)
        return AttendanceOverview(server_now=current.server_now, lesson=current.lesson,
                                  totals=service.get_totals({uid})[uid])


@student_attendance_router.get("/overview")
async def get_overview(identity: Annotated[LoginIdentity, Depends(live_identity)],
                       response: Response, factory=Depends(get_session_factory)) -> AttendanceOverview:
    uid = require_student_access(identity)
    response.headers["Cache-Control"] = "no-store"
    result = await read_for_user(factory, _read_overviews, uid)
    if result is not None:
        return result
    return await run_in_threadpool(_read_one_overview, factory, uid)


@student_attendance_router.get("/totals")
async def get_totals(
    identity: Annotated[LoginIdentity, Depends(live_identity)], response: Response, factory=Depends(get_session_factory),
) -> StudentAttendanceTotals:
    student_id = require_student_access(identity)
    response.headers["Cache-Control"] = "no-store"
    return await read_for_user(factory, _read_totals, student_id)


BATCH_SECONDS = 0.025
_waiting = {}
_running = set()


def _write(factory, session_id, ids):
    with factory() as db:
        service = get_student_attendance_service(db)
        if len(ids) == 1:
            return {ids[0]: service.check_in(ids[0], session_id)}
        return service.check_in_batch(ids, session_id)


async def _flush(key, batch):
    _, factory, session_id = key
    ids = sorted({uid for uid, _, future in batch if not future.cancelled()})
    if not ids:
        return
    try:
        accounts = await run_in_threadpool(read_login_accounts, factory, ids)
        allowed = set()
        for uid, version, future in batch:
            if not future.done():
                try:
                    identity = validate_login(uid, version, accounts.get(uid))
                    allowed.add(require_student_access(identity))
                except HTTPException as exc:
                    future.set_exception(exc)
        results = await run_in_threadpool(_write, factory, session_id, sorted(allowed)) if len(allowed) >= 4 else {}
        if results:
            notify_change(("attendance", factory, session_id))
    except Exception as exc:
        for _, _, future in batch:
            if not future.done():
                future.set_exception(exc)
        return
    for uid, _, future in batch:
        if not future.done():
            future.set_result(results.get(uid))


def _dispatch(key):
    batch, timer = _waiting.pop(key)
    timer.cancel()
    task = asyncio.create_task(_flush(key, batch))
    _running.add(task)
    task.add_done_callback(_running.discard)


@student_attendance_router.put("/{session_id}/check-in")
async def check_in(
    request: Request,
    session_id: Annotated[int, Path(gt=0)],
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> StudentAttendanceResponse:
    # Never retain a request's DB session while waiting for other students.
    student_id, version = login_claims(credentials)
    loop = asyncio.get_running_loop()
    key = loop, factory, session_id
    if key not in _waiting:
        _waiting[key] = [], loop.call_later(BATCH_SECONDS, _dispatch, key)
    batch, _ = _waiting[key]
    future = loop.create_future()
    batch.append((student_id, version, future))
    if len(batch) >= 50:
        _dispatch(key)
    result = await future
    if result is None:
        result = (await run_in_threadpool(_write, factory, session_id, [student_id]))[student_id]
        notify_change(("attendance", factory, session_id))
    request.state.login_id = student_id
    return result
