from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import PositiveInt

from app.core.dependencies import assigned_assistant, require_class_teacher, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.classes.teacher.access import ClassScope, require_class

from .exceptions import ClassConflict, ClassNotFound, InvalidSchedule
from .repository import ClassOverviewRepository
from .schemas import (
    AddSessions,
    AddSessionsResult,
    InsertLesson,
    SlotOption,
    ClassOverview,
    CreateClass,
    EndClassRequest,
    EndClassResult,
    RestoreClassResult,
    UpdateClass,
)
from .service import ClassOverviewService

router = APIRouter(
    prefix="/teacher/classes", dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({ClassConflict: 409, ClassNotFound: 404, InvalidSchedule: 422}),
)


def get_service(db: DbSession) -> ClassOverviewService:
    return ClassOverviewService(ClassOverviewRepository(db))


Service = Annotated[ClassOverviewService, Depends(get_service)]


@router.get("")
def list_classes(service: Service, response: Response, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> list[ClassOverview]:
    response.headers["Cache-Control"] = "no-store"
    return service.list_classes(assistant)


@router.post("", status_code=201, dependencies=[Depends(require_class_teacher)])
def create_class(request: CreateClass, service: Service) -> dict[str, int]:
    return {"id": service.create(request)}


# Trợ giảng chỉnh lớp mình phụ trách như giáo viên (người dùng chốt 23/12), trừ tạo lớp mới và đổi trợ giảng phụ trách.
@router.put("/{class_id}", status_code=204, dependencies=[Depends(require_class)])
def update_class(class_id: PositiveInt, request: UpdateClass, service: Service,
                 assistant: Annotated[int | None, Depends(assigned_assistant)]) -> None:
    if assistant is not None and request.assistant_id not in (None, assistant):
        raise HTTPException(403, "Chỉ giáo viên được đổi trợ giảng phụ trách lớp.")
    service.update(class_id, request)


@router.get("/slot/options")
def slot_options(day: date, shift: Literal["morning", "afternoon", "evening"], service: Service,
                 response: Response, scope: ClassScope) -> list[SlotOption]:
    response.headers["Cache-Control"] = "private, no-store"
    return [option for option in service.slot_options(day, shift) if scope is None or option.id in scope]


@router.post("/{class_id}/sessions/insert", dependencies=[Depends(require_class)])
def insert_lesson(class_id: PositiveInt, request: InsertLesson, service: Service) -> AddSessionsResult:
    return service.insert_lesson(class_id, request)


@router.post("/{class_id}/sessions", dependencies=[Depends(require_class)])
def add_sessions(class_id: PositiveInt, request: AddSessions, service: Service) -> AddSessionsResult:
    return service.add_sessions(class_id, request)


@router.get("/{class_id}/end-preview", dependencies=[Depends(require_class)])
def preview_end(class_id: PositiveInt, service: Service, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    return service.preview_end(class_id)


@router.put("/{class_id}/end", dependencies=[Depends(require_class)])
def end_class(class_id: PositiveInt, service: Service, request: EndClassRequest | None = None) -> EndClassResult:
    return service.end(class_id, request)


# Lát 4.3: mở lại lớp kết thúc nhầm. Giáo viên và trợ giảng phụ trách lớp (như Kết thúc lớp).
@router.post("/{class_id}/restore", dependencies=[Depends(require_class)])
def restore_class(class_id: PositiveInt, service: Service) -> RestoreClassResult:
    return service.restore(class_id)
