from sqlalchemy import func, or_, select

from app.models.classroom import Class
from app.models.schedule import ClassSession


def class_ends_at():
    """Ngày hết hạn có thể sớm hơn giờ kết thúc của buổi cuối đã dời."""
    later_session_end = (
        select(func.max(ClassSession.ends_at))
        .where(ClassSession.class_id == Class.id, ClassSession.status == "scheduled",
               ClassSession.ends_at > Class.ends_at)
        .correlate(Class).scalar_subquery()
    )
    return func.coalesce(later_session_end, Class.ends_at)


def class_open_at(now):
    later_session = (select(ClassSession.id)
                     .where(ClassSession.class_id == Class.id, ClassSession.status == "scheduled",
                            ClassSession.ends_at > now)
                     .correlate(Class).exists())
    return or_(Class.ends_at.is_(None), Class.ends_at > now, later_session)


def senior_enrollment_open_at(now):
    """Ghi danh khối 12 hết hiệu lực ngay khi lớp và các buổi dời đã kết thúc."""
    return or_(Class.grade != 12, class_open_at(now))
