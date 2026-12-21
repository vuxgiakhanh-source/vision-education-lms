from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.realtime import read_for_user
from app.core.responses import private_json
from app.database.database import get_session_factory

from .repository import LeaderboardRepository
from .schemas import Leaderboard
from .service import LeaderboardService

router = APIRouter(prefix="/student/exams")


@router.get("/leaderboard", response_model=Leaderboard)
async def read_leaderboard(
    request: Request,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    class_id: Annotated[int | None, Query(gt=0)] = None,
    exam_id: Annotated[int | None, Query(gt=0)] = None,
    limit: Annotated[int, Query(ge=3, le=500)] = 30,
    factory=Depends(get_session_factory),
) -> Response:
    data = await read_for_user(factory, _read_group, require_student_access(identity), class_id, exam_id, limit)
    response = private_json(request, data, compress_from=1024)
    response.headers["Cache-Control"] = "private, no-store"
    return response


def _read_group(factory, student_ids, class_id, exam_id, limit):
    with factory() as db:
        return LeaderboardService(LeaderboardRepository(db)).read_group(student_ids, class_id, exam_id, limit)
