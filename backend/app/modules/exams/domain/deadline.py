"""Hạn nộp và ân hạn. Mọi giờ là giờ Việt Nam không múi giờ (core.clock.center_local_now)."""

from __future__ import annotations

from datetime import datetime, timedelta

from app.core.clock import CENTER_TZ

DEFAULT_GRACE_SECONDS = 30
EARLY_ENTRY_MINUTES = 10


def normalize_exam_time(value: datetime) -> datetime:
    """Giờ Việt Nam, chính xác đến giây như cột DATETIME của kỳ thi."""
    try:
        if value.tzinfo is not None:
            value = value.astimezone(CENTER_TZ)
    except OverflowError as exc:
        raise ValueError("Thời gian nằm ngoài khoảng lưu trữ.") from exc
    if value.year < 1000:
        raise ValueError("Thời gian nằm ngoài khoảng lưu trữ.")
    return value.replace(tzinfo=None, microsecond=0)


def duration_fits(opens_at: datetime, closes_at: datetime, duration_minutes: int) -> bool:
    return duration_minutes > 0 and closes_at - opens_at >= timedelta(minutes=duration_minutes)


def can_enter(now: datetime, opens_at: datetime, closes_at: datetime) -> bool:
    """Vào được trong [opens_at, closes_at). Sau giờ đóng thì không bắt đầu lượt mới."""
    return opens_at <= now < closes_at


def in_lobby(now: datetime, opens_at: datetime, early_entry: bool) -> bool:
    """Phòng chờ mở EARLY_ENTRY_MINUTES phút trước giờ mở. Trong phòng chờ chưa tạo lượt, chưa xem đề."""
    return early_entry and opens_at - timedelta(minutes=EARLY_ENTRY_MINUTES) <= now < opens_at


def compute_deadline(now: datetime, closes_at: datetime, duration_minutes: int) -> datetime:
    """Hạn nộp của một lượt, tính MỘT LẦN ở máy chủ lúc bắt đầu.

    Vào muộn thì không được thêm giờ: phòng 08:00–10:00, bài 90 phút, vào 08:45 thì hạn là 10:00
    (không phải 10:15). Vào đúng 08:00 thì hạn là 09:30.
    """
    return min(closes_at, now + timedelta(minutes=duration_minutes))


def is_within_grace(now: datetime, deadline_at: datetime, grace_seconds: int = DEFAULT_GRACE_SECONDS) -> bool:
    """Còn nhận bài đến deadline + ân hạn (mạng chậm lúc bấm Nộp ở giây chót)."""
    return now <= deadline_at + timedelta(seconds=grace_seconds)


def grace_floor(now: datetime, grace_seconds: int = DEFAULT_GRACE_SECONDS) -> datetime:
    """Giá trị `:now_minus_grace` dùng trong câu UPDATE lưu bài: deadline_at >= grace_floor."""
    return now - timedelta(seconds=grace_seconds)
