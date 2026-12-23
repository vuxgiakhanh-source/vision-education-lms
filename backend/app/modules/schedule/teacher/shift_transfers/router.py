from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import PositiveInt

from app.core.dependencies import LoginIdentity, assigned_assistant, get_login_identity
from app.core.enums.user_role import UserRole
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.classes.teacher.access import require_class

from .exceptions import ShiftConflict, ShiftDenied
from .repository import ShiftRepository
from .schemas import Assignment, Decision, LessonAssignment, Offer
from .service import ShiftService

router = APIRouter(prefix="/schedule/shifts", route_class=mapped_error_route({
    ShiftConflict: 409, ShiftDenied: 403,
}))
Identity = Annotated[LoginIdentity, Depends(get_login_identity)]


def service(db: DbSession, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return ShiftService(ShiftRepository(db))


def assistant(identity: Identity):
    if identity.role != UserRole.TEACHING_ASSISTANT:
        raise HTTPException(403, "Chỉ dành cho trợ giảng.")
    return identity.user_id


def teacher(identity: Identity):
    if identity.role != UserRole.TEACHER:
        raise HTTPException(403, "Chỉ giáo viên được phân công.")


Service = Annotated[ShiftService, Depends(service)]
Assistant = Annotated[int, Depends(assistant)]


@router.get("/assignment", dependencies=[Depends(teacher)])
def assignment(svc: Service, class_id: PositiveInt | None = None):
    return svc.assignment(class_id)


@router.put("/assignment/{class_id}", dependencies=[Depends(teacher)], status_code=204)
def assign(class_id: PositiveInt, data: Assignment, svc: Service):
    svc.assign(class_id, data)


@router.get("/month")
def month(uid: Assistant, svc: Service,
          month: Annotated[str | None, Query(pattern=r"^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$")] = None):
    return svc.monthly(uid, month)


@router.get("")
def board(uid: Assistant, svc: Service):
    return svc.board(uid)


@router.post("", status_code=204)
def offer(uid: Assistant, data: Offer, svc: Service):
    svc.offer(uid, data)


@router.put("/{request_id}", status_code=204)
def decide(uid: Assistant, request_id: PositiveInt, data: Decision, svc: Service):
    svc.decide(uid, request_id, data.action)


# Trợ giảng phụ trách lớp phân công các buổi chưa kết thúc của lớp mình; buổi đã qua gắn với công nên chỉ giáo viên xem và sửa.
@router.get("/class/{class_id}", dependencies=[Depends(require_class)])
def class_duties(class_id: PositiveInt, svc: Service, helper: Annotated[int | None, Depends(assigned_assistant)]):
    return svc.class_duties(class_id, upcoming_only=helper is not None)


@router.put("/session/{sid}", status_code=204)
def assign_lesson(sid: PositiveInt, data: LessonAssignment, svc: Service, identity: Identity,
                  helper: Annotated[int | None, Depends(assigned_assistant)]):
    svc.assign_lesson(identity.user_id, sid, data, helper)
