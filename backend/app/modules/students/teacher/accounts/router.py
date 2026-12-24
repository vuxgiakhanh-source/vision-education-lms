from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Request, Response

from app.core.dependencies import (
    LoginIdentity,
    get_login_identity,
    require_teacher_access,
)
from app.core.enums.user_role import UserRole
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.core.system_settings import options

from .exceptions import AccountAccessChanged, LoginPhoneChanged, LoginPhoneTaken, StudentAccountNotFound
from .repository import StudentAccountRepository
from .schemas import ChangeLoginPhone, SetStudentAccountActive, StudentAccount
from .service import StudentAccountService


def require_account_access(request: Request, db: DbSession,
                           identity: Annotated[LoginIdentity, Depends(get_login_identity)]):
    if identity.role in (UserRole.TEACHER, UserRole.TEACHING_ASSISTANT):
        with db.begin():
            config = options(db)
            rights = config.teacher_rights if identity.role == UserRole.TEACHER else config.assistant_rights
        if not rights.accounts or (request.method != "GET" and not rights.manage):
            raise HTTPException(403, "Không có quyền hỗ trợ tài khoản học sinh.")
        return rights.manage
    raise HTTPException(403, "Không có quyền hỗ trợ tài khoản học sinh.")


router = APIRouter(
    prefix="/teacher/students/{student_id}/account",
    dependencies=[Depends(require_teacher_access), Depends(require_account_access)],
    route_class=mapped_error_route({AccountAccessChanged: 403, StudentAccountNotFound: 404, LoginPhoneTaken: 409, LoginPhoneChanged: 409}),
)
StudentId = Annotated[int, Path(gt=0)]


def get_service(request: Request, db: DbSession, identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> StudentAccountService:
    return StudentAccountService(StudentAccountRepository(
        db, identity.user_id, identity.role, identity.access_version, request.client.host if request.client else None,
    ))


AccountService = Annotated[StudentAccountService, Depends(get_service)]


@router.get("")
def get_account(student_id: StudentId, service: AccountService, response: Response,
                can_manage: Annotated[bool, Depends(require_account_access)]) -> StudentAccount:
    response.headers["Cache-Control"] = "no-store"
    return service.get(student_id).model_copy(update={"can_manage": can_manage})


@router.put("/phone")
def change_login_phone(student_id: StudentId, request: ChangeLoginPhone, service: AccountService, http: Request) -> StudentAccount:
    account = service.change_phone(student_id, request.phone_number, request.expected_phone)
    http.state.audited = True  # Service đã ghi dòng nhật ký rõ hơn dòng chung.
    return account


@router.post("/reset-password")
def reset_password(student_id: StudentId, service: AccountService, http: Request) -> StudentAccount:
    account = service.reset_password(student_id)
    http.state.audited = True
    return account


@router.put("/active")
def set_account_active(student_id: StudentId, request: SetStudentAccountActive, service: AccountService, http: Request) -> StudentAccount:
    account = service.set_active(student_id, request.is_active)
    http.state.audited = True
    return account
