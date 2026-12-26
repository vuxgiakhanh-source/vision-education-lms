from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.realtime import read_for_user
from app.database.database import DbSession, get_session_factory

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from ..temporary_transfers.repository import TemporaryTransferRepository
from ..temporary_transfers.service import TemporaryTransferService
from ..upcoming.service import StudentUpcomingSessionService
from .repository import WeeklyScheduleRepository
from .schemas import ScheduleOverview, WeeklyScheduleResponse
from .service import WeeklyScheduleService

weekly_schedule_router = APIRouter()


def get_weekly_schedule_service(db: DbSession) -> WeeklyScheduleService:
    return WeeklyScheduleService(WeeklyScheduleRepository(db), ScheduleRepository(db))


def _read_weeks(factory, ids, monday, weeks):
    with factory() as db:
        return get_weekly_schedule_service(db).read_group(ids, monday, weeks)


def _read_individual(factory, user_id, monday, weeks):
    with factory() as db:
        return get_weekly_schedule_service(db).get_weekly_sessions(user_id, monday, weeks)


def _read_overviews(factory, ids, monday, include_same_lesson=False):
    with factory() as db:
        schedule = ScheduleRepository(db)
        weekly = get_weekly_schedule_service(db)
        weeks = weekly.read_group(ids, monday, 1)
        upcoming = StudentUpcomingSessionService(schedule).upcoming_group(ids)
        clear = TemporaryTransferRepository(db).without_pending(ids)
        results = {uid: ScheduleOverview(week=weeks[uid], upcoming=upcoming[uid], pending=[])
                   for uid in clear if uid in weeks and uid in upcoming}
        if include_same_lesson:
            weekly.add_same_lesson_sessions(list(results.values()))
        return results


def _read_overview(factory, uid, monday, include_same_lesson=False):
    with factory() as db:
        schedule = ScheduleRepository(db)
        weekly = get_weekly_schedule_service(db)
        overview = ScheduleOverview(
            week=weekly.get_weekly_sessions(uid, monday),
            upcoming=StudentUpcomingSessionService(schedule).get_upcoming_session(uid),
            pending=TemporaryTransferService(TemporaryTransferRepository(db), schedule).get_pending_confirmations(uid),
        )
        if include_same_lesson:
            weekly.add_same_lesson_sessions([overview])
        return overview


@weekly_schedule_router.get("/schedule/overview")
async def get_schedule_overview(
    response: Response,
    week_start: Annotated[date, Query(lt=date.max - timedelta(days=date.max.weekday()))],
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    include_same_lesson: bool = False,
    factory=Depends(get_session_factory),
) -> ScheduleOverview:
    uid = require_student_access(identity)
    monday = week_start - timedelta(days=week_start.weekday())
    response.headers["Cache-Control"] = "private, no-store"
    result = await read_for_user(factory, _read_overviews, uid, monday, include_same_lesson)
    if result is not None:
        return result
    try:
        return await run_in_threadpool(_read_overview, factory, uid, monday, include_same_lesson)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(status_code=403, detail="Tài khoản chưa có hồ sơ học sinh") from exc


@weekly_schedule_router.get("/schedule/weekly", response_model=WeeklyScheduleResponse)
async def get_weekly_schedule(
    response: Response,
    week_start: Annotated[date, Query(lt=date.max - timedelta(days=date.max.weekday()))],
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    weeks: Annotated[int, Query(ge=1, le=8)] = 1,
    factory=Depends(get_session_factory),
) -> WeeklyScheduleResponse:
    user_id = require_student_access(identity)
    if week_start.toordinal() - week_start.weekday() + 7 * weeks > date.max.toordinal():
        raise HTTPException(status_code=422, detail="Khoảng tuần không hợp lệ")
    response.headers["Cache-Control"] = "private, no-store"
    monday = week_start - timedelta(days=week_start.weekday())
    result = await read_for_user(factory, _read_weeks, user_id, monday, weeks)
    if result is not None:
        return result
    try:
        return await run_in_threadpool(_read_individual, factory, user_id, monday, weeks)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa có hồ sơ học sinh",
        ) from exc
