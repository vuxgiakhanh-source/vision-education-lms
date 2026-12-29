from sqlalchemy import JSON, Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint

from app.core.base import Base


class RefreshToken(Base):
    """Phiên "Ghi nhớ đăng nhập". Chỉ lưu SHA-256 của token: lộ bảng này cũng không dùng được token.

    Mỗi lần làm mới, token cũ bị thu hồi (`revoked_at`) và trỏ sang token mới (`replaced_by_id`). Token đã thu hồi
    mà còn được gửi lại (ngoài vài giây hai tab cùng làm mới) nghĩa là token bị đánh cắp: thu hồi cả họ phiên.
    """

    __tablename__ = "refresh_tokens"
    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_refresh_tokens_token_hash"),
        Index("ix_refresh_tokens_user_id", "user_id"),
        Index("ix_refresh_tokens_family", "family"),
    )
    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    access_version = Column(Integer, default=0, server_default="0", nullable=False)
    token_hash = Column(String(64), nullable=False)
    family = Column(String(36), nullable=False)  # mọi token sinh ra từ cùng một lần đăng nhập
    created_at = Column(DateTime, nullable=False)
    expires_at = Column(DateTime, nullable=False)  # hạn của cả phiên, không kéo dài khi làm mới
    revoked_at = Column(DateTime, nullable=True)
    replaced_by_id = Column(Integer, ForeignKey("refresh_tokens.id"), nullable=True)


class AdminTotp(Base):
    """Xác thực hai lớp của admin. `secret` đã mã hóa; mã khôi phục chỉ lưu SHA-256."""

    __tablename__ = "admin_totp"
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, autoincrement=False)
    secret = Column(String(255), nullable=False)
    confirmed_at = Column(DateTime, nullable=True)  # trống: mới quét mã, chưa bật
    last_step = Column(Integer, nullable=False)  # nhịp 30 giây đã dùng gần nhất, chặn dùng lại mã
    recovery = Column(JSON, nullable=False)
