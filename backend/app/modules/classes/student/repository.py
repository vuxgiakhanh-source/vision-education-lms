from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.classroom import Class, ClassEnrollment
from app.models.student import Student
from app.models.user import User
from app.modules.classes.repository import class_open_at


def _enrolled_at(now: datetime):
    return ClassEnrollment.starts_at <= now, or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now)


class StudentClassRepository:
    def __init__(self, db: Session):
        self.db = db

    def current_classes(self, ids: set[int], now: datetime) -> dict[int, Class]:
        query = (select(ClassEnrollment.student_id, Class).join_from(Class, ClassEnrollment, ClassEnrollment.class_id == Class.id)
                 .join(Student, Student.user_id == ClassEnrollment.student_id)
                 .where(Student.user_id.in_(ids), Student.withdrawn_at.is_(None),
                        Class.grade == Student.grade, Class.starts_at <= now,
                        class_open_at(now), *_enrolled_at(now))
                 .order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc()))
        result = {}
        for uid, classroom in self.db.execute(query):
            result.setdefault(uid, classroom)
        return result

    def members(self, class_id: int, grade: int, now: datetime) -> list[tuple[int, str]]:
        enrolled = (select(ClassEnrollment.id).where(ClassEnrollment.student_id == Student.user_id,
                                                    ClassEnrollment.class_id == class_id, *_enrolled_at(now)).exists())
        query = (select(User.id, User.full_name).join(Student, Student.user_id == User.id)
                 .where(Student.grade == grade, Student.withdrawn_at.is_(None), enrolled)
                 .order_by(User.full_name, User.id))
        return [(uid, name) for uid, name in self.db.execute(query)]

    def active_user_name(self, user_id: int | None) -> str | None:
        if user_id is None:
            return None
        return self.db.scalar(select(User.full_name).where(User.id == user_id, User.is_active.is_(True)))
