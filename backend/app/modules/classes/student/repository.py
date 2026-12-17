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

    def current_class(self, student_id: int, now: datetime) -> Class | None:
        query = (select(Class).join(ClassEnrollment, ClassEnrollment.class_id == Class.id)
                 .join(Student, Student.user_id == ClassEnrollment.student_id)
                 .where(Student.user_id == student_id, Student.withdrawn_at.is_(None),
                        Class.grade == Student.grade, Class.starts_at <= now,
                        class_open_at(now), *_enrolled_at(now))
                 .order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc()).limit(1))
        return self.db.scalar(query)

    def members(self, class_id: int, grade: int, now: datetime) -> list[tuple[int, str]]:
        enrolled = (select(ClassEnrollment.id).where(ClassEnrollment.student_id == Student.user_id,
                                                    ClassEnrollment.class_id == class_id, *_enrolled_at(now)).exists())
        query = (select(User.id, User.full_name).join(Student, Student.user_id == User.id)
                 .where(Student.grade == grade, Student.withdrawn_at.is_(None), enrolled)
                 .order_by(User.full_name, User.id))
        return list(self.db.execute(query).tuples())
