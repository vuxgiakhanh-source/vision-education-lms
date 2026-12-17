from typing import Annotated

from fastapi import APIRouter, Depends, Response
from pydantic import PositiveInt

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import ClassConflict, ClassNotFound, InvalidSchedule
from .repository import ClassOverviewRepository
from .schemas import AddSessionsResult, ClassOverview, CreateClass, EndClassResult, UpdateClass, WeeklySchedule
from .service import ClassOverviewService

router = APIRouter(
    prefix="/teacher/classes", dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({ClassConflict: 409, ClassNotFound: 404, InvalidSchedule: 422}),
)


def get_service(db: DbSession) -> ClassOverviewService:
    return ClassOverviewService(ClassOverviewRepository(db))


Service = Annotated[ClassOverviewService, Depends(get_service)]


@router.get("")
def list_classes(service: Service, response: Response) -> list[ClassOverview]:
    response.headers["Cache-Control"] = "no-store"
    return service.list_classes()


@router.post("", status_code=201)
def create_class(request: CreateClass, service: Service) -> dict[str, int]:
    return {"id": service.create(request)}


@router.put("/{class_id}", status_code=204)
def update_class(class_id: PositiveInt, request: UpdateClass, service: Service) -> None:
    service.update(class_id, request)


@router.post("/{class_id}/sessions")
def add_sessions(class_id: PositiveInt, request: WeeklySchedule, service: Service) -> AddSessionsResult:
    return service.add_sessions(class_id, request)


@router.put("/{class_id}/end")
def end_class(class_id: PositiveInt, service: Service) -> EndClassResult:
    return service.end(class_id)
