from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from pydantic import PositiveInt

from app.core.dependencies import LoginIdentity, live_identity, require_teacher_access
from app.core.enums.user_role import UserRole
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.schedule.student.exceptions import StudentGradeNotFoundException
from app.modules.schedule.student.permanent_transfers.schemas import (
    ConfirmPermanentTransferRequest,
)
from app.modules.schedule.student.permanent_transfers.service import (
    PermanentTransferConflict,
)
from app.modules.schedule.student.temporary_transfers.schemas import (
    ConfirmTemporaryTransferRequest,
)
from app.modules.schedule.student.temporary_transfers.service import (
    TemporaryTransferConflict,
)

from .exceptions import EnrollmentConflict, EnrollmentForbidden
from .repository import EnrollmentRepository
from .schemas import EnrollmentChange, EnrollmentOptions
from .service import EnrollmentService


async def enrollment_teacher(request: Request, identity: Annotated[LoginIdentity, Depends(live_identity)]):
    request.state.login_id = require_teacher_access(identity)
    return identity.user_id if identity.role == UserRole.TEACHING_ASSISTANT else None


router = APIRouter(
    prefix="/teacher/students/{student_id}/enrollment",
    route_class=mapped_error_route({
        EnrollmentConflict: 409, EnrollmentForbidden: 403, StudentGradeNotFoundException: 404,
    }),
)


def get_service(db: DbSession, assistant: Annotated[int | None, Depends(enrollment_teacher)]) -> EnrollmentService:
    return EnrollmentService(EnrollmentRepository(db), assistant)


Service = Annotated[EnrollmentService, Depends(get_service)]


@router.get("")
def options(student_id: PositiveInt, service: Service, response: Response) -> EnrollmentOptions:
    response.headers["Cache-Control"] = "no-store"
    return service.options(student_id)


@router.post("", status_code=204)
def change(student_id: PositiveInt, data: EnrollmentChange, service: Service) -> None:
    service.change(student_id, data)


@router.post("/permanent")
def permanent(student_id: PositiveInt, data: ConfirmPermanentTransferRequest, service: Service):
    try:
        return service.permanent.confirm_transfer(student_id, data, assistant=service.assistant)
    except PermanentTransferConflict as exc:
        raise EnrollmentConflict("Lớp, sĩ số hoặc lịch học đã thay đổi. Hãy tải lại.") from exc


@router.put("/temporary/{original_id}")
def temporary(student_id: PositiveInt, original_id: PositiveInt, data: ConfirmTemporaryTransferRequest, service: Service):
    try:
        return service.temporary.confirm_transfer(student_id, original_id, data, assistant=service.assistant)
    except TemporaryTransferConflict as exc:
        raise EnrollmentConflict("Buổi học đã thay đổi hoặc không còn khả dụng. Hãy tải lại.") from exc
