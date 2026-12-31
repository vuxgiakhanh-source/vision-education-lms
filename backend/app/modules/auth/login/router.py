import os
import random
from collections import Counter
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
from app.core.request_limits import AttemptBudget, client_network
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
# Mỗi mạng được sai 40 lần liền trên mỗi tiến trình, sau đó 2 giây một lần. Chỉ đếm lần SAI: cả trung tâm chung một
# mạng nên đăng nhập đúng không bao giờ làm hết lượt. Không có giới hạn này, một máy gửi số điện thoại bừa liên tục
# chiếm hết hàng chờ bcrypt và không ai đăng nhập được.
_network_failures = AttemptBudget(40, 2)
# Một mạng dội lượt sai lấp đầy hàng chờ trước khi kịp bị chặn. Mạng đang có dưới 2 lượt chờ vẫn được vào thêm
# 16 chỗ này, nên người ở mạng khác không bị báo đông vì kẻ dội.
_RESERVED_QUEUE = 16
_waiting_by_network: Counter[str | None] = Counter()
# Đăng nhập ĐÚNG lặp đi lặp lại cũng tốn bcrypt: giới hạn theo từng số điện thoại trên từng mạng.
_phone_attempts = AttemptBudget(20, 6)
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


def _check_network(network: str | None) -> None:
    wait = _network_failures.wait(network) if network else 0
    if wait:
        raise HTTPException(
            status_code=429,
            detail="Mạng này vừa đăng nhập sai quá nhiều lần. Đợi một lát hoặc dùng mạng khác.",
            headers={"Retry-After": str(wait)},
        )


@asynccontextmanager
async def _login_slot(request: Request):
    # Giới hạn cả thời gian đợi limiter trong worker và đợi suất chung liên tiến trình.
    long_wait = request.headers.get("Prefer") == "wait=24" and not _SLOT_DIR
    timeout = _LONG_WAIT if long_wait else _QUEUE_TIMEOUT
    capacity = _LONG_QUEUE if long_wait else MAX_QUEUED_LOGINS
    deadline = current_time() + timeout
    limiter = get_login_limiter()
    waiting = limiter.statistics().tasks_waiting
    network = client_network(request)
    if waiting >= capacity and (
            network is None or _waiting_by_network[network] >= 2 or waiting >= capacity + _RESERVED_QUEUE):
        raise _busy()
    _waiting_by_network[network] += 1
    try:
        with move_on_after(timeout) as wait:
            await limiter.acquire()
    finally:
        _waiting_by_network[network] -= 1
        if not _waiting_by_network[network]:
            del _waiting_by_network[network]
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
    network = client_network(request)
    _check_network(network)
    wait = _phone_attempts.spend((network, login_request.phone_number[:20])) if network else 0
    if wait:
        raise HTTPException(429, f"Số điện thoại này vừa đăng nhập quá nhiều lần. Thử lại sau {wait} giây.",
                            headers={"Retry-After": str(wait)})
    try:
        async with _login_slot(request):
            # Lượt đã xếp hàng từ trước khi mạng này hết lượt cũng dừng ở đây, không băm mật khẩu nữa.
            _check_network(network)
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
        _network_failures.spend(network)
        raise HTTPException(
            status_code=401,
            detail="Mật khẩu hoặc số điện thoại không đúng"
        )
    except WrongPasswordException as exc:
        _network_failures.spend(network)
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
        _network_failures.spend(network)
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

