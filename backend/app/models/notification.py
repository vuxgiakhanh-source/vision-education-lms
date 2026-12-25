from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, false

from app.core.base import Base


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        UniqueConstraint("event_key", "user_id", name="uq_notice_event"),
        Index("ix_notifications_user_id_id", "user_id", "id"),
        Index("ix_notifications_user_id_read", "user_id", "is_read"),
        Index("ix_notifications_push_pending", "push_pending", "id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    topic = Column(String(32), nullable=False)
    created_at = Column(DateTime, nullable=False)
    is_read = Column(Boolean, nullable=False, default=False)
    title = Column(String(100))
    body = Column(String(512))
    href = Column(String(200))
    event_key = Column(String(128))
    # Mọi thông báo mới chờ tiến trình nền đẩy tới điện thoại. Dòng có trước khi thêm cột thì không đẩy lại.
    push_pending = Column(Boolean, nullable=False, default=True, server_default=false())


class PushSubscription(Base):
    """Một trình duyệt đã bật thông báo đẩy. Mỗi thiết bị chỉ thuộc tài khoản đăng nhập gần nhất trên máy đó."""

    __tablename__ = "push_subscriptions"
    __table_args__ = (
        UniqueConstraint("endpoint_hash", name="uq_push_subscriptions_endpoint_hash"),
        Index("ix_push_subscriptions_user_id", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # Đổi hoặc đặt lại mật khẩu làm các thiết bị cũ ngừng nhận tới khi đăng nhập lại.
    access_version = Column(Integer, nullable=False)
    endpoint_hash = Column(String(64), nullable=False)
    endpoint = Column(String(1024), nullable=False)
    p256dh = Column(String(100), nullable=False)
    auth = Column(String(32), nullable=False)
    updated_at = Column(DateTime, nullable=False)
