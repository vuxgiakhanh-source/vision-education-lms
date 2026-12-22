"""API phiên ghi nhớ đăng nhập. Refresh token chỉ nằm trong cookie httpOnly: JavaScript (kể cả mã độc chèn vào
trang) không đọc được. SameSite=Lax nên trang web khác không gửi kèm cookie khi POST tới đây."""

from collections.abc import Callable
from typing import Annotated

from anyio import to_thread
from fastapi import APIRouter, Cookie, Depends, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.database.database import DbSession, get_session_factory
from app.modules.auth.login.schemas import LoginResponse
from app.modules.auth.login.service import create_login_response

from .exceptions import SessionAccountLockedError, SessionInvalidError
from .repository import SessionRepository
from .service import IssuedSession, SessionService

REFRESH_COOKIE = "lms_refresh"
session_router = APIRouter(prefix="/auth")


def get_session_service(db: DbSession) -> SessionService:
    return SessionService(SessionRepository(db))


SessionStarter = Callable[[int, UserRole, int], IssuedSession]


async def get_session_starter(
    factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> SessionStarter:
    # Dùng cùng factory với LoginRepository. Chỉ mở phiên sau khi xác thực và chọn ghi nhớ.
    def start(user_id: int, role: UserRole, access_version: int) -> IssuedSession:
        with factory() as db:
            return SessionService(SessionRepository(db)).start(user_id, role, access_version)

    return start


def set_refresh_cookie(response: Response, issued: IssuedSession) -> None:
    response.set_cookie(
        REFRESH_COOKIE, issued.raw_token, max_age=issued.max_age, httponly=True, secure=settings.is_production,
        samesite="lax", path="/",
    )


def clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(REFRESH_COOKIE, path="/", httponly=True, secure=settings.is_production, samesite="lax")


def _rejected(status_code: int, detail: object) -> JSONResponse:
    # Trả lỗi và xóa cookie trong CÙNG phản hồi (HTTPException sẽ bỏ cookie đã đặt trên `response`).
    result = JSONResponse(status_code=status_code, content={"detail": detail})
    clear_refresh_cookie(result)
    return result


@session_router.post("/refresh", response_model=LoginResponse)
async def refresh(
    request: Request,
    response: Response,
    service: Annotated[SessionService, Depends(get_session_service)],
    lms_refresh: Annotated[str | None, Cookie()] = None,
):
    try:
        result = await to_thread.run_sync(service.refresh, lms_refresh)
    except SessionAccountLockedError:
        return _rejected(403, {"code": "ACCOUNT_LOCKED", "message": "Tài khoản đã bị khóa."})
    except SessionInvalidError as error:
        return _rejected(401, str(error))
    request.state.login_id = result.account.id
    request.state.login_role = result.account.role.value
    if result.session is not None:
        set_refresh_cookie(response, result.session)
    return create_login_response(result.account)


@session_router.post("/logout", status_code=204)
async def logout(
    request: Request,
    response: Response,
    service: Annotated[SessionService, Depends(get_session_service)],
    lms_refresh: Annotated[str | None, Cookie()] = None,
) -> Response:
    request.state.session_owner = await to_thread.run_sync(service.revoke, lms_refresh)
    result = Response(status_code=204)
    clear_refresh_cookie(result)
    return result

