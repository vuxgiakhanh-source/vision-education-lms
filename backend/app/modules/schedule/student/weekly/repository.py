from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, and_, or_, select
from sqlalchemy.orm import Session

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession
from app.models.student import Student


class WeeklyScheduleRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_grade_state(self, student_id: int) -> Row[tuple[int, datetime | None]] | None:
        return self.db.execute(
            select(Student.grade, Student.promoted_at).where(Student.user_id == student_id)
        ).one_or_none()

    def get_grade_enrollments(
        self, student_id: int, starts_from: datetime, starts_before: datetime
    ) -> Sequence[Row[tuple[int, datetime]]]:
        return self.db.execute(
            select(Class.grade, ClassEnrollment.starts_at).join(ClassEnrollment, ClassEnrollment.class_id == Class.id).where(
                ClassEnrollment.student_id == student_id, ClassEnrollment.starts_at < starts_before,
                or_(ClassEnrollment.ends_at.is_(None), and_(
                    ClassEnrollment.ends_at > starts_from, ClassEnrollment.ends_at > ClassEnrollment.starts_at,
                )),
            ).order_by(ClassEnrollment.starts_at, ClassEnrollment.id)
        ).all()

    def get_sessions_in_range(
        self,
        grade: int,
        starts_from: datetime,
        starts_before: datetime,
    ) -> Sequence[Row]:
        statement = (
            select(
                ClassSession.id,
                ClassSession.class_id,
                Class.name.label("class_name"),
                ClassSession.teaching_week,
                ClassSession.topic,
                ClassSession.starts_at,
                ClassSession.ends_at,
            )
            .join(Class, ClassSession.class_id == Class.id)
            .where(
                Class.grade == grade,
                ClassSession.starts_at >= starts_from,
                ClassSession.starts_at < starts_before,
                ClassSession.status == "scheduled",
            )
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        return self.db.execute(statement).all()
