import random
from typing import Annotated

from anyio import CapacityLimiter, to_thread
from anyio.lowlevel import RunVar
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session, sessionmaker
from starlette.background import BackgroundTask

from app.core.logger import logger
from app.core.security import InvalidPasswordError
from app.database.database import get_session_factory

from .exceptions import (
    EmptyPasswordException,
    InvalidPhoneNumberException,
    TooManyLoginAttemptsException,
    UserLockedException,
    UserNotFoundException,
    WrongPasswordException,
)
from app.modules.auth.session.router import SessionStarter, clear_refresh_cookie, get_session_starter, set_refresh_cookie

from .repository import LoginRepository
from .schemas import LoginRequest, LoginResponse
from .service import LoginService


login_router = APIRouter()
MAX_CONCURRENT_LOGINS = 4
# Số lượt đăng nhập được xếp hàng chờ bcrypt trong mỗi tiến trình. Quá mức này trả 503 ngay kèm Retry-After ngẫu nhiên.
# Đo ngày 26/11/2026 (500 em bấm đăng nhập cùng lúc, API 4 CPU): không giới hạn hàng chờ thì request chờ tới khi
# trình duyệt hết hạn rồi gửi lại, máy chủ vẫn băm mật khẩu cho request đã bỏ, CPU kẹt 400% và chỉ 150/500 em vào được.
MAX_QUEUED_LOGINS = 16
_login_limiter = RunVar[CapacityLimiter]("login_limiter")
_login_thread_limiter = RunVar[CapacityLimiter]("login_thread_limiter")


def get_login_limiter() -> CapacityLimiter:
    limiter = _login_limiter.get(None)
    if limiter is None:
        limiter = CapacityLimiter(MAX_CONCURRENT_LOGINS)
        _login_limiter.set(limiter)
    return limiter


def get_login_thread_limiter() -> CapacityLimiter:
    limiter = _login_thread_limiter.get(None)
    if limiter is None:
        limiter = CapacityLimiter(MAX_CONCURRENT_LOGINS)
        _login_thread_limiter.set(limiter)
    return limiter


async def get_auth_service(
    session_factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> LoginService:
    return LoginService(LoginRepository(session_factory))


def _busy() -> HTTPException:
    # Ngẫu nhiên để 500 em không cùng gửi lại vào một giây.
    return HTTPException(
        status_code=503,
        detail="Hệ thống đang đông, vui lòng thử lại sau vài giây.",
        headers={"Retry-After": str(random.randint(2, 8))},
    )


@login_router.post("/login", response_model=LoginResponse)
async def login(
    login_request: LoginRequest,
    request: Request,
    response: Response,
    auth_service: Annotated[LoginService, Depends(get_auth_service)],
    start_session: Annotated[SessionStarter, Depends(get_session_starter)],
):
    limiter = get_login_limiter()
    if limiter.statistics().tasks_waiting >= MAX_QUEUED_LOGINS:
        raise _busy()
    try:
        async with limiter:
            # Trình duyệt đã bỏ request (hết hạn chờ, tải lại trang) thì không tốn 200 ms CPU băm mật khẩu cho nó.
            if await request.is_disconnected():
                return Response(status_code=499)
            # Băm mật khẩu ngoài vòng lặp sự kiện bằng limiter luồng riêng để không chiếm worker dùng chung của các API khác.
            result = await to_thread.run_sync(
                auth_service.login,
                login_request,
                limiter=get_login_thread_limiter(),
            )
        if login_request.remember:
            user_id, role = auth_service.authenticated_account(result)
            set_refresh_cookie(response, await to_thread.run_sync(start_session, user_id, role))
        else:
            clear_refresh_cookie(response)
        return result
    except UserNotFoundException:
        raise HTTPException(
            status_code=401,
            detail="Mật khẩu hoặc số điện thoại không đúng"
        )
    except WrongPasswordException as exc:
        # Trả lời trước, ghi bộ đếm sau. Phải trả JSONResponse có background: BackgroundTasks của FastAPI
        # bị bỏ khi endpoint ném HTTPException.
        return JSONResponse(
            status_code=401,
            content={"detail": "Mật khẩu hoặc số điện thoại không đúng"},
            background=BackgroundTask(auth_service.record_failed_login, exc.user_id),
        )
    except InvalidPhoneNumberException:
        logger.warning("Đăng nhập thất bại: Số điện thoại không hợp lệ")
        raise HTTPException(
            status_code=400,
            detail="Số điện thoại phải có đúng 10 chữ số"
        )
    except EmptyPasswordException:
        logger.warning("Đăng nhập thất bại: Mật khẩu không được để trống")
        raise HTTPException(
            status_code=400,
            detail="Mật khẩu không được để trống"
        )
    except InvalidPasswordError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except TooManyLoginAttemptsException as exc:
        raise HTTPException(
            status_code=429,
            detail=f"Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau {exc.retry_after_seconds} giây.",
            headers={"Retry-After": str(exc.retry_after_seconds)},
        )
    except UserLockedException:
        logger.warning("Đăng nhập thất bại: Tài khoản đã bị khóa")
        raise HTTPException(
            status_code=403,
            detail="Tài khoản của bạn đã bị khóa"
        )

