from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.core.realtime import read_for_user
from app.core.security import decode_access_token
from app.database.database import get_session_factory
from app.models.user import User

security = HTTPBearer()

ACCOUNT_LOCKED_DETAIL = {
    "code": "ACCOUNT_LOCKED",
    "message": "Tài khoản của bạn đã bị khóa",
}

@dataclass(frozen=True)
class LoginIdentity:
    user_id: int
    access_version: int
    role: UserRole
    must_change_password: bool


def login_claims(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
) -> tuple[int, int]:
    token = credentials.credentials
    try:
        payload = decode_access_token(token)
        user_id = payload.get("id")
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Token thiếu user id"
            )
        access_version = payload.get("access_version", 0)
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token không hợp lệ hoặc đã hết hạn"
        )
    return user_id, access_version


def validate_login(user_id: int, access_version: int, account) -> LoginIdentity:
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tài khoản không tồn tại trong hệ thống",
        )
    if not account.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=ACCOUNT_LOCKED_DETAIL,
        )
    if account.access_version != access_version:
        raise HTTPException(status_code=401, detail="Phiên đăng nhập không còn hiệu lực.")
    return LoginIdentity(user_id, access_version, account.role, account.must_change_password)


_ACCOUNTS = select(User.id, User.access_version, User.is_active, User.must_change_password, User.role)


def get_login_identity(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    session_factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> LoginIdentity:
    user_id, version = login_claims(credentials)
    with session_factory() as db:
        account = db.execute(_ACCOUNTS.where(User.id == user_id)).one_or_none()
    identity = validate_login(user_id, version, account)
    request.state.login_id = identity.user_id
    request.state.login_role = identity.role.value
    return identity


def read_login_accounts(session_factory, user_ids):
    with session_factory() as db:
        return {row.id: row for row in db.execute(_ACCOUNTS.where(User.id.in_(user_ids)))}


async def live_identity(
    request: Request,
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    session_factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> LoginIdentity:
    uid, version = login_claims(credentials)
    account = await read_for_user(session_factory, read_login_accounts, uid)
    identity = validate_login(uid, version, account)
    # login_id also controls notification fan-out. Keep read-only diagnostics separate.
    request.state.audit_id = identity.user_id
    request.state.login_role = identity.role.value
    return identity


def get_current_user_id(identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> int:
    return identity.user_id


def _get_lms_role(identity: LoginIdentity) -> UserRole:
    if identity.must_change_password:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Vui lòng đổi mật khẩu trước khi tiếp tục",
        )
    return identity.role


def require_student_access(
    identity: Annotated[LoginIdentity, Depends(get_login_identity)],
) -> int:
    if _get_lms_role(identity) != UserRole.STUDENT:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ học sinh mới có quyền truy cập",
        )
    return identity.user_id


def require_teacher_access(
    identity: Annotated[LoginIdentity, Depends(get_login_identity)],
) -> int:
    if _get_lms_role(identity) not in TEACHING_STAFF:
        raise HTTPException(403, "Chỉ giáo viên và trợ giảng mới có quyền truy cập")
    return identity.user_id


def require_archive_access(identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> int:
    if _get_lms_role(identity) not in (UserRole.ADMIN, UserRole.TEACHER):
        raise HTTPException(403, "Chỉ quản trị viên và giáo viên được xem lưu trữ.")
    return identity.user_id


def require_class_teacher(identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> int:
    if _get_lms_role(identity) != UserRole.TEACHER:
        raise HTTPException(403, "Chỉ giáo viên được điều chỉnh lớp và lịch dạy.")
    return identity.user_id


def assigned_assistant(identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> int | None:
    require_teacher_access(identity)
    return identity.user_id if identity.role == UserRole.TEACHING_ASSISTANT else None


def require_finance_access(identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> int:
    if _get_lms_role(identity) != UserRole.TEACHER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ giáo viên mới có quyền truy cập",
        )
    return identity.user_id
