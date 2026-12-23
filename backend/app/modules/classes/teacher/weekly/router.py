from typing import Annotated

from fastapi import APIRouter, Depends, Response
from pydantic import PositiveInt

from app.core.dependencies import require_teacher_access
from app.modules.classes.teacher.access import require_class
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from ..overview.exceptions import ClassConflict, ClassNotFound, InvalidSchedule
from .repository import WeeklyRepository
from .schemas import WeeklyChange
from .service import WeeklyService

router = APIRouter(prefix="/teacher/classes/{class_id}/weekly", dependencies=[Depends(require_teacher_access), Depends(require_class)],
                   route_class=mapped_error_route({ClassConflict: 409, ClassNotFound: 404, InvalidSchedule: 422}))


def service(db: DbSession):
    return WeeklyService(WeeklyRepository(db))


Service = Annotated[WeeklyService, Depends(service)]


@router.get("")
def current(class_id: PositiveInt, svc: Service, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    return svc.current(class_id)


@router.post("/preview")
def preview(class_id: PositiveInt, data: WeeklyChange, svc: Service):
    return svc.plan(class_id, data, save=False)


@router.put("")
def save(class_id: PositiveInt, data: WeeklyChange, svc: Service):
    return svc.plan(class_id, data, save=True)
