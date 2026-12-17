from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from jose import JWTError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker
from app.core.enums.user_role import UserRole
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


def get_login_identity(
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
    session_factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> LoginIdentity:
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
    with session_factory() as db:
        account = db.execute(
            select(User.access_version, User.is_active, User.must_change_password, User.role).where(User.id == user_id)
        ).one_or_none()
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
    if _get_lms_role(identity) != UserRole.TEACHER:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Chỉ giáo viên mới có quyền truy cập",
        )
    return identity.user_id
