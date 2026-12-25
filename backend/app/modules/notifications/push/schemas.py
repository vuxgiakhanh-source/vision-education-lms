from base64 import urlsafe_b64decode
from typing import Annotated
from urllib.parse import urlsplit

from pydantic import AfterValidator, BaseModel, Field

# Máy chủ sẽ gửi yêu cầu tới địa chỉ này, nên chỉ nhận dịch vụ đẩy của các trình duyệt, không nhận địa chỉ tùy ý.
PUSH_HOSTS = ("fcm.googleapis.com", "push.apple.com", "push.services.mozilla.com", "notify.windows.com")


def push_endpoint(value: str) -> str:
    try:
        url = urlsplit(value)
        port = url.port
    except ValueError:
        raise ValueError("Địa chỉ nhận thông báo không hợp lệ.") from None
    host = url.hostname or ""
    if (not value.isascii() or url.scheme != "https" or url.username is not None or port not in (None, 443)
            or not any(host == name or host.endswith("." + name) for name in PUSH_HOSTS)):
        raise ValueError("Địa chỉ nhận thông báo không hợp lệ.")
    return value


def _key(size: int):
    def check(value: str) -> str:
        if len(urlsafe_b64decode(value + "=" * (-len(value) % 4))) != size:
            raise ValueError("Khóa của thiết bị không hợp lệ.")
        return value

    return check


Endpoint = Annotated[str, Field(max_length=1024), AfterValidator(push_endpoint)]


class PushKeys(BaseModel):
    p256dh: Annotated[str, Field(max_length=100, pattern=r"^[A-Za-z0-9_-]+$"), AfterValidator(_key(65))]
    auth: Annotated[str, Field(max_length=32, pattern=r"^[A-Za-z0-9_-]+$"), AfterValidator(_key(16))]


class PushDevice(BaseModel):
    endpoint: Endpoint
    keys: PushKeys


class PushEndpoint(BaseModel):
    endpoint: Endpoint


class PushConfig(BaseModel):
    public_key: str | None
