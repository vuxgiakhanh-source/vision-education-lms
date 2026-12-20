from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response

from app.core.dependencies import require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import LoginPhoneChanged, LoginPhoneTaken, StudentAccountNotFound
from .repository import StudentAccountRepository
from .schemas import ChangeLoginPhone, SetStudentAccountActive, StudentAccount
from .service import StudentAccountService


router = APIRouter(
    prefix="/teacher/students/{student_id}/account",
    dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({StudentAccountNotFound: 404, LoginPhoneTaken: 409, LoginPhoneChanged: 409}),
)
StudentId = Annotated[int, Path(gt=0)]


def get_service(db: DbSession) -> StudentAccountService:
    return StudentAccountService(StudentAccountRepository(db))


AccountService = Annotated[StudentAccountService, Depends(get_service)]


@router.get("")
def get_account(student_id: StudentId, service: AccountService, response: Response) -> StudentAccount:
    response.headers["Cache-Control"] = "no-store"
    return service.get(student_id)


@router.put("/phone")
def change_login_phone(student_id: StudentId, request: ChangeLoginPhone, service: AccountService) -> StudentAccount:
    return service.change_phone(student_id, request.phone_number, request.expected_phone)


@router.post("/reset-password")
def reset_password(student_id: StudentId, service: AccountService) -> StudentAccount:
    return service.reset_password(student_id)


@router.put("/active")
def set_account_active(student_id: StudentId, request: SetStudentAccountActive, service: AccountService) -> StudentAccount:
    return service.set_active(student_id, request.is_active)
