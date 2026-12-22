from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import PositiveInt

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core import clock
from app.modules.classes.repository import assigned_students
from app.database.database import DbSession

from .repository import StudentResultsRepository
from .schemas import StudentResults
from .service import StudentResultsService

router = APIRouter(prefix="/teacher/students")


@router.get("/{student_id}/results")
def results(student_id: PositiveInt, teacher_id: Annotated[int, Depends(require_teacher_access)],
            db: DbSession, response: Response, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> StudentResults:
    response.headers["Cache-Control"] = "no-store"
    if assistant is not None:
        with db.begin():
            if student_id not in db.scalars(assigned_students(assistant, clock.center_local_now())):
                raise HTTPException(404, "Không tìm thấy học sinh.")
    data = StudentResultsService(StudentResultsRepository(db)).get(teacher_id, student_id)
    if data is None:
        raise HTTPException(404, "Không tìm thấy học sinh.")
    return data
