from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, and_, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAttendance
from app.models.student import Student

from ..repository import enrollment_covers_session


class WeeklyScheduleRepository:
    def __init__(self, db: Session):
        self.db = db

    def single_grade_students(self, ids: set[int], start: datetime, end: datetime):
        # Individual reads still handle grade changes and progress after permanent transfers.
        has_attendance = select(SessionAttendance.session_id).where(
            SessionAttendance.student_id == Student.user_id,
        ).correlate(Student).exists()
        special = select(ClassEnrollment.id).join(Class, Class.id == ClassEnrollment.class_id).where(
            ClassEnrollment.student_id == Student.user_id,
            or_(and_(ClassEnrollment.completed_through_teaching_week.is_not(None), has_attendance),
                and_(Class.grade != Student.grade, ClassEnrollment.starts_at < end,
                     or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > start))),
        ).exists()
        return self.db.execute(select(Student.user_id, Student.grade).where(
            Student.user_id.in_(ids), or_(Student.promoted_at.is_(None), Student.promoted_at <= start),
            ~special,
        )).all()

    def enrolled_sessions(self, ids, session_ids):
        return self.db.execute(
            select(ClassEnrollment.student_id, ClassSession.id).select_from(ClassSession)
            .join(ClassEnrollment, enrollment_covers_session())
            .where(ClassEnrollment.student_id.in_(ids), ClassSession.id.in_(session_ids))
        ).all()

    def presences(self, ids, grade, session_ids, teaching_weeks, now):
        return self.db.execute(
            select(SessionAttendance.student_id, ClassSession.id, ClassSession.teaching_week)
            .join(ClassSession, ClassSession.id == SessionAttendance.session_id)
            .join(Class, Class.id == ClassSession.class_id)
            .where(SessionAttendance.student_id.in_(ids), Class.grade == grade,
                   ClassSession.status == "scheduled", ClassSession.starts_at <= now,
                   or_(ClassSession.id.in_(session_ids), ClassSession.teaching_week.in_(teaching_weeks)))
        ).all()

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

    def same_lesson_sessions(self, session_ids: set[int]) -> Sequence[Row]:
        original = aliased(ClassSession)
        original_class = aliased(Class)
        return self.db.execute(
            select(original.id.label("original_id"), ClassSession.id, Class.name.label("class_name"),
                   Class.grade, ClassSession.teaching_week, ClassSession.topic,
                   ClassSession.starts_at, ClassSession.ends_at)
            .select_from(original)
            .join(original_class, original_class.id == original.class_id)
            .join(Class, Class.grade == original_class.grade)
            .join(ClassSession, and_(ClassSession.class_id == Class.id,
                                     ClassSession.teaching_week == original.teaching_week))
            .where(original.id.in_(session_ids), Class.id != original.class_id,
                   original.status == "scheduled", ClassSession.status == "scheduled")
            .order_by(ClassSession.starts_at, ClassSession.id)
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
                Class.grade,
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
