"""Chặn một người hoặc một mạng dùng hết sức của máy chủ. Mỗi tiến trình API đếm riêng, không chạm DB."""
import math
import re
from collections import Counter, OrderedDict
from collections.abc import Callable, Hashable
from ipaddress import ip_address, ip_network
from threading import Lock
from time import monotonic

from fastapi import HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

MAX_BODY_BYTES = 5 * 1024 * 1024
MAX_UPLOAD_BYTES = 55 * 1024 * 1024  # Bằng client_max_body_size của Nginx.
# Một thẻ trình duyệt mở 1-3 luồng cập nhật. Vẫn đủ cho nhiều thẻ và nhiều thiết bị.
MAX_STREAMS_PER_ACCOUNT = 20
MAX_REPORTED_ERRORS = 20
_UPLOAD_PATH = re.compile(
    r"/(?:(?:student/practice|teacher/exams)/imports/source-files|teacher/materials(?:/\d+/content)?"
    r"|teacher/students/imports)/?"
)


class AttemptBudget:
    """Mỗi khóa có `capacity` lượt, hồi lại một lượt sau mỗi `refill_seconds` giây."""

    def __init__(self, capacity: int, refill_seconds: float, *, max_keys: int = 10_000,
                 clock: Callable[[], float] = monotonic):
        self.capacity = capacity
        self.refill_seconds = refill_seconds
        self.max_keys = max_keys
        self.clock = clock
        self._lock = Lock()
        self._used: OrderedDict[Hashable, tuple[float, float]] = OrderedDict()

    def _current(self, key: Hashable, now: float) -> float:
        used, since = self._used.get(key, (0.0, now))
        return max(0.0, used - (now - since) / self.refill_seconds)

    def _wait(self, used: float) -> int:
        return max(0, math.ceil((used - self.capacity + 1) * self.refill_seconds))

    def wait(self, key: Hashable) -> int:
        """Số giây phải chờ trước lượt tiếp theo, 0 là được thử ngay."""
        with self._lock:
            return self._wait(self._current(key, self.clock()))

    def spend(self, key: Hashable) -> int:
        """Dùng một lượt nếu còn. Trả số giây phải chờ khi đã hết."""
        with self._lock:
            now = self.clock()
            used = self._current(key, now)
            wait = self._wait(used)
            if not wait:
                self._used[key] = used + 1, now
                self._used.move_to_end(key)
                if len(self._used) > self.max_keys:
                    self._used.popitem(last=False)
            return wait


def client_network(request: Request) -> str | None:
    """Địa chỉ mạng của người gọi. Một nhà mạng cấp cả dải /64 IPv6 cho một máy nên gộp theo dải."""
    try:
        address = ip_address(request.client.host if request.client else "")
    except ValueError:
        return None
    return str(ip_network((address, 64), strict=False)) if address.version == 6 else str(address)


async def validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
    # Mặc định FastAPI gửi trả nguyên dữ liệu sai: gói lớn làm máy chủ bận nhiều giây, mật khẩu cũng bị lặp lại.
    errors = [{key: value for key, value in error.items() if key not in ("input", "url")}
              for error in exc.errors()[:MAX_REPORTED_ERRORS]]
    return JSONResponse(status_code=422, content={"detail": jsonable_encoder(errors)})


class RequestLimits:
    """Giới hạn dung lượng gửi lên trước khi đọc vào RAM và số luồng cập nhật đang mở của một tài khoản."""

    def __init__(self, app):
        self.app = app
        self.streams: Counter[int] = Counter()

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = dict(scope["headers"])
        upload = (headers.get(b"content-type", b"").lower().startswith(b"multipart/form-data")
                  and _UPLOAD_PATH.fullmatch(scope["path"]) is not None)
        limit = MAX_UPLOAD_BYTES if upload else MAX_BODY_BYTES
        declared = headers.get(b"content-length", b"0")
        if not declared.isdigit() or int(declared) > limit:
            return await _too_large()(scope, receive, send)
        received = 0
        account = None
        refused = False

        async def limited_receive():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > limit:
                raise HTTPException(413, "Dữ liệu gửi lên quá lớn.")
            return message

        async def limited_send(message):
            nonlocal account, refused
            if message["type"] == "http.response.start" and any(
                    key.lower() == b"content-type" and value.startswith(b"text/event-stream")
                    for key, value in message.get("headers", [])):
                state = scope.get("state", {})
                actor = state.get("audit_id", state.get("login_id"))
                if actor is not None:
                    if self.streams[actor] >= MAX_STREAMS_PER_ACCOUNT:
                        refused = True
                        await JSONResponse({"detail": "Tài khoản đang mở quá nhiều thẻ. Đóng bớt rồi thử lại."}, 429,
                                           {"Retry-After": "30"})(scope, receive, send)
                        raise RuntimeError("Quá số luồng cập nhật của một tài khoản")
                    account = actor
                    self.streams[actor] += 1
            await send(message)

        try:
            await self.app(scope, limited_receive, limited_send)
        except Exception:
            # Đã trả 429, lỗi trên chỉ để dừng luồng vừa mở.
            if not refused:
                raise
        finally:
            if account is not None:
                self.streams[account] -= 1
                if not self.streams[account]:
                    del self.streams[account]


def _too_large() -> JSONResponse:
    return JSONResponse({"detail": "Dữ liệu gửi lên quá lớn."}, 413)
