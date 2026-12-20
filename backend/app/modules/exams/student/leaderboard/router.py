from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response

from app.core.dependencies import require_student_access
from app.database.database import DbSession

from .repository import LeaderboardRepository
from .schemas import Leaderboard
from .service import LeaderboardService

router = APIRouter(prefix="/student/exams")


@router.get("/leaderboard")
def read_leaderboard(
    response: Response,
    db: DbSession,
    student_id: Annotated[int, Depends(require_student_access)],
    class_id: Annotated[int | None, Query(gt=0)] = None,
    exam_id: Annotated[int | None, Query(gt=0)] = None,
) -> Leaderboard:
    response.headers["Cache-Control"] = "private, no-store"
    return LeaderboardService(LeaderboardRepository(db)).read(student_id, class_id, exam_id)
