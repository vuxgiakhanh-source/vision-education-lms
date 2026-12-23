from datetime import timedelta

from sqlalchemy import exists, select

from app.models.classroom import Class
from app.models.material import GradeMaterial
from app.models.notification import Notification
from app.models.schedule import ClassSession
from app.models.user import User


class DashboardRepository:
    def __init__(self, db):
        self.db = db

    def missing_materials(self, now, assistant=None):
        """`assistant`: chỉ lấy buổi của các lớp trợ giảng này phụ trách."""
        lesson = ClassSession
        span = timedelta(days=7)
        shared = exists().where(
            GradeMaterial.grade == Class.grade, GradeMaterial.teaching_week == lesson.teaching_week,
        )
        query = (
            select(lesson.id, Class.grade, lesson.teaching_week, lesson.starts_at)
            .join(Class, Class.id == lesson.class_id)
            .where(lesson.status == "scheduled", lesson.teaching_week.is_not(None),
                   lesson.ends_at >= now - span, lesson.starts_at <= now + span, ~shared)
            .order_by(lesson.starts_at, lesson.id)
        )
        if assistant is not None:
            query = query.where(Class.assistant_id == assistant)
        return self.db.execute(query)

    def lock_recipient(self, uid):
        return self.db.scalar(select(User.id).where(User.id == uid, User.is_active.is_(True)).with_for_update())

    def sent(self, ids, *, lock=False):
        if not ids:
            return set()
        query = select(Notification.user_id, Notification.topic).where(
            Notification.user_id.in_(ids), Notification.topic.like("coach:%"))
        return set(self.db.execute(query.with_for_update() if lock else query))

    def deliver(self, uid, topics, now):
        self.db.add_all(Notification(user_id=uid, topic=topic, created_at=now) for topic in topics)
        self.db.commit()
