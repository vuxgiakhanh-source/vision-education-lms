"""Xác thực hai lớp cho admin: mã 6 số theo thời gian (TOTP, RFC 6238) và mã khôi phục dùng một lần."""

import base64
import hashlib
import hmac
import re
import secrets
import time
from collections.abc import Callable
from urllib.parse import quote

from cryptography.fernet import Fernet
from reportlab.graphics.barcode.qr import QrCodeWidget

from app.core.activity import record
from app.core.clock import center_local_now
from app.core.config import settings
from app.core.enums.user_role import UserRole
from app.core.security import verify_password
from app.models.auth_session import AdminTotp
from app.modules.auth.session.repository import SessionRepository
from app.modules.auth.session.service import SessionService

from .exceptions import SecondFactorRejected, SecondFactorRequired, TwoFactorConflict, WrongPassword
from .repository import TwoFactorRepository
from .schemas import SetupResponse, TwoFactorStatus

STEP_SECONDS = 30
RECOVERY_CODES = 8


def _cipher() -> Fernet:
    # Khóa bí mật được mã hóa trong DB, nên một bản sao lưu DB bị lộ chưa đủ để tạo mã.
    digest = hashlib.sha256(b"admin-totp:" + settings.secret_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def totp(secret: str, step: int) -> str:
    digest = hmac.new(base64.b32decode(secret), step.to_bytes(8, "big"), hashlib.sha1).digest()
    offset = digest[-1] & 15
    return f"{(int.from_bytes(digest[offset:offset + 4], 'big') & 0x7FFFFFFF) % 1_000_000:06d}"


def _recovery_hash(code: str) -> str:
    return hashlib.sha256(re.sub(r"[\s-]", "", code).lower().encode()).hexdigest()


def _qr_svg(text: str) -> str:
    qr = QrCodeWidget(text, barLevel="M").qr
    qr.make()
    size = qr.getModuleCount()
    path = "".join(f"M{x + 4} {y + 4}h1v1h-1z" for y in range(size) for x in range(size) if qr.isDark(y, x))
    side = size + 8
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {side} {side}" shape-rendering="crispEdges">'
           f'<path fill="#fff" d="M0 0h{side}v{side}H0z"/><path d="{path}"/></svg>')
    return "data:image/svg+xml;base64," + base64.b64encode(svg.encode()).decode()


class TwoFactorService:
    def __init__(self, repository: TwoFactorRepository, ip: str | None = None,
                 now: Callable[[], float] = time.time):
        self.repository = repository
        self.db = repository.db
        self.ip = ip
        self.now = now

    def _accept(self, row: AdminTotp, code: str) -> bool:
        """Người gọi đang giữ khóa dòng, nên cùng một mã không thể được nhận hai lần."""
        digits = re.sub(r"\s", "", code)
        if re.fullmatch(r"[0-9]{6}", digits):
            secret = _cipher().decrypt(row.secret.encode()).decode()
            current = int(self.now()) // STEP_SECONDS
            for step in (current - 1, current, current + 1):  # điện thoại lệch giờ tối đa một nhịp
                if step > row.last_step and hmac.compare_digest(totp(secret, step), digits):
                    row.last_step = step
                    return True
            return False
        used = _recovery_hash(code)
        if row.confirmed_at is not None and used in row.recovery:
            row.recovery = [item for item in row.recovery if item != used]
            return True
        return False

    def verify_login(self, user_id: int, code: str | None) -> None:
        with self.db.begin():
            row = self.repository.get(user_id, lock=True)
            if row is None or row.confirmed_at is None:
                return
            if not code or not code.strip():
                raise SecondFactorRequired()
            if not self._accept(row, code):
                raise SecondFactorRejected(user_id)

    def status(self, user_id: int) -> TwoFactorStatus:
        with self.db.begin():
            row = self.repository.get(user_id)
            enabled = row is not None and row.confirmed_at is not None
            return TwoFactorStatus(enabled=enabled, recovery_left=len(row.recovery) if enabled else 0)

    def _check_password(self, user_id: int, password: str) -> None:
        if not verify_password(password, self.repository.password_hash(user_id)):
            raise WrongPassword("Mật khẩu không đúng.")

    def setup(self, user_id: int, password: str) -> SetupResponse:
        self._check_password(user_id, password)
        secret = base64.b32encode(secrets.token_bytes(20)).decode()
        with self.db.begin():
            user = self.repository.lock_user(user_id)
            row = self.repository.get(user_id, lock=True)
            if row is not None and row.confirmed_at is not None:
                raise TwoFactorConflict("Xác thực hai lớp đang bật. Hãy tắt trước khi đổi thiết bị.")
            if row is None:
                row = AdminTotp(user_id=user_id)
                self.db.add(row)
            row.secret, row.last_step, row.recovery = _cipher().encrypt(secret.encode()).decode(), 0, []
            label = quote(f"Vision Education:{user.phone_number}", safe=":")
        uri = f"otpauth://totp/{label}?secret={secret}&issuer={quote('Vision Education')}"
        return SetupResponse(secret=secret, uri=uri, qr=_qr_svg(uri))

    def confirm(self, user_id: int, version: int, code: str, refresh_token: str | None):
        """Bật và đăng xuất mọi phiên khác: các phiên đó được mở khi chưa cần mã."""
        codes = [secrets.token_hex(5) for _ in range(RECOVERY_CODES)]
        with self.db.begin():
            user = self.repository.lock_user(user_id)
            row = self.repository.get(user_id, lock=True)
            if user.access_version != version or row is None or row.confirmed_at is not None:
                raise TwoFactorConflict("Trạng thái đã thay đổi. Hãy tải lại trang.")
            if not self._accept(row, code):
                raise SecondFactorRejected()
            row.confirmed_at = center_local_now()
            row.recovery = [_recovery_hash(item) for item in codes]
            user.access_version += 1
            session = SessionService(SessionRepository(self.db)).replace_after_password_change(
                user_id, version, refresh_token)
            self._log(user, "Bật xác thực hai lớp")
            self.db.flush()
            self.db.expunge(user)
        return [f"{item[:5]}-{item[5:]}" for item in codes], user, session

    def disable(self, user_id: int, password: str, code: str) -> None:
        self._check_password(user_id, password)
        with self.db.begin():
            user = self.repository.lock_user(user_id)
            row = self.repository.get(user_id, lock=True)
            if row is None or row.confirmed_at is None:
                raise TwoFactorConflict("Xác thực hai lớp chưa bật.")
            if not self._accept(row, code):
                raise SecondFactorRejected()
            self.db.delete(row)
            self._log(user, "Tắt xác thực hai lớp")

    def _log(self, user, action: str) -> None:
        record(self.db, user.id, UserRole(user.role).value, "Tài khoản", action,
               f"#{user.id} · {user.full_name}"[:255], 200, self.ip)
