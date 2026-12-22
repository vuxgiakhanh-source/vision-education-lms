from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import PositiveInt

from app.core.dependencies import LoginIdentity, get_login_identity
from app.core.enums.user_role import UserRole
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import ShiftConflict, ShiftDenied
from .repository import ShiftRepository
from .schemas import Assignment, Decision, Offer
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
def month(uid: Assistant, svc: Service):
    return svc.monthly(uid)


@router.get("")
def board(uid: Assistant, svc: Service):
    return svc.board(uid)


@router.post("", status_code=204)
def offer(uid: Assistant, data: Offer, svc: Service):
    svc.offer(uid, data)


@router.put("/{request_id}", status_code=204)
def decide(uid: Assistant, request_id: PositiveInt, data: Decision, svc: Service):
    svc.decide(uid, request_id, data.action)
