from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.realtime import read_for_user
from app.database.database import DbSession, get_session_factory
from starlette.concurrency import run_in_threadpool

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .schemas import UpcomingSessionResponse
from .service import StudentUpcomingSessionService


student_upcoming_router = APIRouter()


def get_student_upcoming_service(db: DbSession) -> StudentUpcomingSessionService:
    return StudentUpcomingSessionService(ScheduleRepository(db))


def _read_upcoming(factory, ids):
    with factory() as db:
        return {uid: (lesson,) for uid, lesson in get_student_upcoming_service(db).upcoming_group(ids).items()}


def _read_one(factory, student_id):
    with factory() as db:
        return get_student_upcoming_service(db).get_upcoming_session(student_id)


@student_upcoming_router.get("/schedule/upcoming")
async def get_upcoming_session(
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> UpcomingSessionResponse | None:
    student_id = require_student_access(identity)
    result = await read_for_user(factory, _read_upcoming, student_id)
    if result is not None:
        return result[0]
    try:
        return await run_in_threadpool(_read_one, factory, student_id)
    except StudentGradeNotFoundException as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản chưa có hồ sơ học sinh",
        ) from exc
