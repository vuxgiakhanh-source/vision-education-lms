import os
import random
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from anyio import CapacityLimiter, current_time, move_on_after, sleep, to_thread
from anyio.lowlevel import RunVar
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.orm import Session, sessionmaker
from starlette.background import BackgroundTask

from app.core.logger import logger
from app.core.security import InvalidPasswordError
from app.database.database import get_session_factory
from app.modules.admin.two_factor.exceptions import SecondFactorRejected, SecondFactorRequired
from app.modules.auth.session.router import (
    SessionStarter,
    clear_refresh_cookie,
    get_session_starter,
    set_refresh_cookie,
)

from .exceptions import (
    EmptyPasswordException,
    InvalidPhoneNumberException,
    TooManyLoginAttemptsException,
    UserLockedException,
    UserNotFoundException,
    WrongPasswordException,
)
from .repository import LoginRepository
from .schemas import LoginRequest, LoginResponse
from .service import LoginService

login_router = APIRouter()
MAX_CONCURRENT_LOGINS = 4
# Số lượt đăng nhập được xếp hàng chờ bcrypt trong mỗi tiến trình. Quá mức này trả 503 ngay kèm Retry-After ngẫu nhiên.
# Đo ngày 26/11/2026 (500 em bấm đăng nhập cùng lúc, API 4 CPU): không giới hạn hàng chờ thì request chờ tới khi
# trình duyệt hết hạn rồi gửi lại, máy chủ vẫn băm mật khẩu cho request đã bỏ, CPU kẹt 400% và chỉ 150/500 em vào được.
# systemd tạo thư mục riêng cho các worker cùng chia suất bcrypt trên máy 4 vCPU.
_SLOT_DIR = os.getenv("LMS_LOGIN_SLOT_DIR")
# Phân phối socket có thể lệch về một worker. Cho phép cả lớp 100 em
# chờ trong trường hợp đó, nhưng vẫn áp hạn chờ cho từng request.
MAX_QUEUED_LOGINS = 100 - MAX_CONCURRENT_LOGINS if _SLOT_DIR else 32
_QUEUE_TIMEOUT = 11  # Chừa thời gian trả kết quả trước timeout HTTP 15 giây.
# New clients allow 30s for login only. Keep headroom for the hash and session write.
_LONG_WAIT = 24
_LONG_QUEUE = 72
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
    # Khi hàng chờ đã đầy, để worker giải phóng đủ chỗ trước
    # đợt thử lại. Client cộng thêm 0–2 giây để tránh gửi đồng loạt.
    return HTTPException(
        status_code=503,
        detail="Hệ thống đang đông, vui lòng thử lại sau vài giây.",
        headers={"Retry-After": str(random.randint(2 if _SLOT_DIR else 5, 8))},
    )


@asynccontextmanager
async def _login_slot(request: Request):
    # Giới hạn cả thời gian đợi limiter trong worker và đợi suất chung liên tiến trình.
    long_wait = request.headers.get("Prefer") == "wait=24" and not _SLOT_DIR
    timeout = _LONG_WAIT if long_wait else _QUEUE_TIMEOUT
    capacity = _LONG_QUEUE if long_wait else MAX_QUEUED_LOGINS
    deadline = current_time() + timeout
    limiter = get_login_limiter()
    if limiter.statistics().tasks_waiting >= capacity:
        raise _busy()
    with move_on_after(timeout) as wait:
        await limiter.acquire()
    if wait.cancelled_caught:
        raise _busy()
    try:
        if not _SLOT_DIR:
            yield
            return
        import fcntl

        # flock nhả khi đóng file, kể cả khi worker bị dừng. Không giữ kết nối DB lúc đợi.
        while current_time() < deadline:
            if await request.is_disconnected():
                raise HTTPException(status_code=499)
            for slot in range(3):
                with (Path(_SLOT_DIR) / f"bcrypt-{slot}").open("a") as handle:
                    try:
                        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                    except BlockingIOError:
                        continue
                    yield
                    return
            await sleep(random.uniform(0.015, 0.045))
        raise _busy()
    finally:
        limiter.release()


@login_router.post("/login", response_model=LoginResponse)
async def login(
    login_request: LoginRequest,
    request: Request,
    response: Response,
    auth_service: Annotated[LoginService, Depends(get_auth_service)],
    start_session: Annotated[SessionStarter, Depends(get_session_starter)],
):
    try:
        async with _login_slot(request):
            # Trình duyệt đã bỏ request (hết hạn chờ, tải lại trang) thì không tốn 200 ms CPU băm mật khẩu cho nó.
            if await request.is_disconnected():
                return Response(status_code=499)
            # Băm mật khẩu ngoài vòng lặp sự kiện bằng limiter luồng riêng để không chiếm worker dùng chung của các API khác.
            result = await to_thread.run_sync(
                auth_service.login,
                login_request,
                limiter=get_login_thread_limiter(),
            )
        if isinstance(auth_service, LoginService):
            request.state.login_id = auth_service.authenticated_account(result)[0]
            request.state.login_role = result.role.value
        if login_request.remember:
            account = auth_service.authenticated_account(result)
            set_refresh_cookie(response, await to_thread.run_sync(start_session, *account))
        else:
            clear_refresh_cookie(response)
        return result
    except UserNotFoundException:
        raise HTTPException(
            status_code=401,
            detail="Mật khẩu hoặc số điện thoại không đúng"
        )
    except WrongPasswordException as exc:
        if request is not None:
            request.state.attempted_account = exc.user_id
        # Trả lời trước, ghi bộ đếm sau. Phải trả JSONResponse có background: BackgroundTasks của FastAPI
        # bị bỏ khi endpoint ném HTTPException.
        return JSONResponse(
            status_code=401,
            content={"detail": "Mật khẩu hoặc số điện thoại không đúng"},
            background=BackgroundTask(auth_service.record_failed_login, exc.user_id),
        )
    except SecondFactorRequired:
        raise HTTPException(status_code=401, detail={
            "code": "OTP_REQUIRED", "message": "Nhập mã 6 số trong ứng dụng xác thực.",
        })
    except SecondFactorRejected as exc:
        # Tính như một lần sai mật khẩu: cùng bộ đếm, cùng thời gian chờ, cùng cảnh báo bảo mật.
        request.state.attempted_account = exc.user_id
        return JSONResponse(
            status_code=401,
            content={"detail": {"code": "OTP_INVALID", "message": str(exc)}},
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

