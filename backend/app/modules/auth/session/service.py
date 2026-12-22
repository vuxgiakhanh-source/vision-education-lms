"""Phiên "Ghi nhớ đăng nhập": refresh token xoay vòng, lưu dạng băm, thu hồi được.

Access token (JWT) vẫn ngắn như trước. Khi nó hết hạn, trình duyệt dùng refresh token trong cookie httpOnly để xin
access token mới mà không gõ mật khẩu, nên không chạy bcrypt: 500 em đã đăng nhập trong tuần vào thi không còn
dồn bcrypt cùng một lúc.
"""

import hashlib
import secrets
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import center_local_now
from app.core.enums.user_role import UserRole
from app.models.auth_session import RefreshToken
from app.models.user import User
from app.modules.admin.repository import options

from .exceptions import SessionAccountLockedError, SessionInvalidError
from .repository import SessionAccount, SessionRepository

# Người dùng chốt 26/11/2026: học sinh 7 ngày (không lâu hơn để các em còn nhớ mật khẩu). Giáo viên quyền lớn hơn
# (sửa đề, xem điểm, nộp thay) nên tối đa 12 giờ. Hạn tính từ lúc đăng nhập, không kéo dài khi làm mới.
SESSION_LIFETIME = {UserRole.STUDENT: timedelta(days=7)}
STAFF_SESSION_LIFETIME = timedelta(hours=12)
# Hai tab cùng làm mới bằng một token: tab đến sau trong khoảng này vẫn nhận access token, không bị coi là đánh cắp.
REUSE_GRACE = timedelta(seconds=30)


def lifetime_for(role: UserRole) -> timedelta:
    return SESSION_LIFETIME.get(role, STAFF_SESSION_LIFETIME)


def hash_token(raw: str) -> str:
    return hashlib.sha256(raw.encode("ascii")).hexdigest()


@dataclass(frozen=True)
class IssuedSession:
    raw_token: str
    expires_at: datetime
    max_age: int  # giây còn lại tới hạn phiên, tính cùng đồng hồ với `expires_at` để đặt thời hạn cookie


@dataclass(frozen=True)
class RefreshResult:
    account: SessionAccount
    session: IssuedSession | None  # None: tab khác vừa đổi token, giữ cookie hiện có


class SessionService:
    def __init__(self, repository: SessionRepository, now_fn: Callable[[], datetime] = center_local_now):
        self.repository = repository
        self.now_fn = now_fn

    @property
    def db(self) -> Session:
        return self.repository.db

    def start(self, user_id: int, role: UserRole, access_version: int) -> IssuedSession:
        now = self.now_fn()
        config = options(self.db)
        duration = (timedelta(days=config.student_days) if role == UserRole.STUDENT
                    else timedelta(hours=config.staff_hours))
        if config.sessions:
            self.db.scalar(select(User.id).where(User.id == user_id).with_for_update())
            older = self.db.scalars(select(RefreshToken.family).where(
                RefreshToken.user_id == user_id, RefreshToken.access_version == access_version,
                RefreshToken.revoked_at.is_(None), RefreshToken.expires_at > now
            ).order_by(RefreshToken.id.desc()).offset(config.sessions - 1)).all()
            for family in older:
                self.repository.revoke_family(family, now)
        issued, _ = self._issue(user_id, access_version, str(uuid.uuid4()), now, now + duration)
        self.db.commit()
        return issued

    def refresh(self, raw_token: str | None) -> RefreshResult:
        if not raw_token or not raw_token.isascii():
            raise SessionInvalidError("Phiên đăng nhập đã hết hạn.")
        digest = hash_token(raw_token)
        try:
            account = self.repository.lock_account_for_token(digest)
            token = self.repository.lock_by_hash(digest) if account else None
            now = self.now_fn()
            if account is None or token is None or token.user_id != account.id or token.expires_at <= now:
                raise SessionInvalidError("Phiên đăng nhập đã hết hạn.")
            if not account.is_active:
                self.repository.revoke_user(token.user_id, now)
                self.db.commit()
                raise SessionAccountLockedError("Tài khoản đã bị khóa.")
            if token.access_version != account.access_version:
                raise SessionInvalidError("Phiên đăng nhập không còn hiệu lực.")
            if token.revoked_at is not None:
                if token.replaced_by_id is not None and now - token.revoked_at <= REUSE_GRACE:
                    self.db.commit()
                    return RefreshResult(account, None)
                # Token đã đổi từ lâu (hoặc đã đăng xuất) mà vẫn được gửi: có thể bị đánh cắp. Thu hồi cả họ phiên.
                self.repository.revoke_family(token.family, now)
                self.db.commit()
                raise SessionInvalidError("Phiên đăng nhập không còn hiệu lực.")
            issued, new_id = self._issue(token.user_id, token.access_version, token.family, now, token.expires_at)
            token.revoked_at = now
            token.replaced_by_id = new_id
            self.db.commit()
            return RefreshResult(account, issued)
        except Exception:
            if self.db.in_transaction():
                self.db.rollback()
            raise

    def revoke(self, raw_token: str | None) -> int | None:
        """Đăng xuất: thu hồi cả họ phiên của token này (mọi token đã đổi từ cùng một lần đăng nhập)."""
        if not raw_token or not raw_token.isascii():
            return
        digest = hash_token(raw_token)
        with self.db.begin():
            account = self.repository.lock_account_for_token(digest)
            if account is None:
                return None
            token = self.repository.lock_by_hash(digest)
            if token is None or token.user_id != account.id:
                return None
            self.repository.revoke_family(token.family, self.now_fn())
            return account.id

    def replace_after_password_change(
        self, user_id: int, previous_version: int, raw_token: str | None,
    ) -> IssuedSession | None:
        """Caller holds the account lock and commits both changes together."""
        now = self.now_fn()
        expiry = None
        if raw_token and raw_token.isascii():
            expiry = self.repository.active_expiry(hash_token(raw_token), user_id, previous_version, now)
        self.repository.revoke_user(user_id, now)
        if expiry is None:
            return None
        issued, _ = self._issue(user_id, previous_version + 1, str(uuid.uuid4()), now, expiry)
        return issued

    def _issue(self, user_id: int, access_version: int, family: str, now: datetime, expires_at: datetime) -> tuple[IssuedSession, int]:
        raw = secrets.token_urlsafe(32)
        row = self.repository.add(RefreshToken(
            user_id=user_id, access_version=access_version, token_hash=hash_token(raw), family=family,
            created_at=now, expires_at=expires_at,
        ))
        return IssuedSession(raw, expires_at, max(0, int((expires_at - now).total_seconds()))), row.id
