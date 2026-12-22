from typing import Annotated

from fastapi import APIRouter, Depends, Response
from pydantic import PositiveInt

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.classes.teacher.access import require_class

from .exceptions import ClassNotFound
from .repository import ClassGradesRepository
from .schemas import ClassGrades
from .service import ClassGradesService

router = APIRouter(
    prefix="/teacher/classes/{class_id}/grades",
    dependencies=[Depends(require_class)],
    route_class=mapped_error_route({ClassNotFound: 404}),
)


@router.get("")
def class_grades(class_id: PositiveInt, db: DbSession, response: Response,
                 teacher_id: Annotated[int, Depends(require_teacher_access)]) -> ClassGrades:
    response.headers["Cache-Control"] = "no-store"
    return ClassGradesService(ClassGradesRepository(db)).get(teacher_id, class_id)
