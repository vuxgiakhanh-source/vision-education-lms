from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import PositiveInt

from app.core.dependencies import require_teacher_access
from app.database.database import DbSession

from .repository import StudentResultsRepository
from .schemas import StudentResults
from .service import StudentResultsService


router = APIRouter(prefix="/teacher/students")


@router.get("/{student_id}/results")
def results(student_id: PositiveInt, teacher_id: Annotated[int, Depends(require_teacher_access)],
            db: DbSession, response: Response) -> StudentResults:
    response.headers["Cache-Control"] = "no-store"
    data = StudentResultsService(StudentResultsRepository(db)).get(teacher_id, student_id)
    if data is None:
        raise HTTPException(404, "Không tìm thấy học sinh.")
    return data
