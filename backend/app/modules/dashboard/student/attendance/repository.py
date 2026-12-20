from datetime import datetime

from sqlalchemy import and_, bindparam, insert, select
from sqlalchemy.orm import Session

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance
from app.models.student import Student
from app.modules.schedule.student.repository import ScheduleRepository


def _check_in_query(*, batch=False):
    student_id = Student.user_id if batch else bindparam("uid")
    session_id, now = bindparam("sid"), bindparam("at_time")
    here = select(SessionAttendance.student_id).where(
        SessionAttendance.student_id == student_id, SessionAttendance.session_id == session_id,
    ).exists()
    elsewhere = select(SessionAttendance.student_id).join(
        ClassSession, ClassSession.id == SessionAttendance.session_id,
    ).where(
        SessionAttendance.student_id == student_id, ClassSession.id != session_id,
        ClassSession.status == "scheduled", ClassSession.starts_at <= now, ClassSession.ends_at > now,
    ).exists()
    # A historical transfer can only cause an extra progress lookup, never skip a current one.
    has_progress = select(ClassEnrollment.id).where(
        ClassEnrollment.student_id == student_id,
        ClassEnrollment.completed_through_teaching_week.is_not(None),
    ).exists()
    if batch:
        absence = select(SessionAbsence.student_id).where(
            SessionAbsence.session_id == session_id, SessionAbsence.student_id == student_id,
        ).exists()
        return select(Student.user_id, ScheduleRepository.batch_check_in_session()).where(
            Student.user_id.in_(bindparam("uids", expanding=True)),
            ~here, ~elsewhere, ~has_progress, ~absence,
        )
    return (
        select(Class.name, Class.grade, here, elsewhere, SessionAbsence, has_progress)
        .select_from(Class).outerjoin(SessionAbsence, and_(
            SessionAbsence.session_id == session_id, SessionAbsence.student_id == student_id,
        )).where(Class.id == bindparam("class_id"))
    )


_CHECK_IN_STATE = _check_in_query()
_BATCH_STATE = _check_in_query(batch=True)
_LOCK_STUDENTS = select(Student.user_id).where(
    Student.user_id.in_(bindparam("uids", expanding=True)),
).order_by(Student.user_id).with_for_update()


class StudentAttendanceRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def lock_students(self, ids: list[int]) -> list[int]:
        return list(self.db.scalars(_LOCK_STUDENTS, {"uids": ids}))

    def batch_assignments(self, ids: list[int], session_id: int, now: datetime):
        return self.db.execute(_BATCH_STATE, {"uids": ids, "sid": session_id, "at_time": now}).all()

    def record_batch(self, session_id: int, ids: list[int]) -> None:
        self.db.execute(insert(SessionAttendance), [
            {"session_id": session_id, "student_id": uid} for uid in ids
        ])

    def get_class_info(self, class_id: int) -> tuple[str | None, int | None]:
        row = self.db.execute(select(Class.name, Class.grade).where(Class.id == class_id)).one_or_none()
        return (row.name, row.grade) if row else (None, None)

    def present_lessons(self, ids, now: datetime):
        query = (
            select(SessionAttendance.student_id, ClassSession, Class.name, Class.grade)
            .select_from(ClassSession)
            .join(SessionAttendance, SessionAttendance.session_id == ClassSession.id)
            .join(Class, Class.id == ClassSession.class_id)
            .join(Student, Student.user_id == SessionAttendance.student_id)
            .where(SessionAttendance.student_id.in_(ids), Student.grade.is_not(None),
                   ClassSession.status == "scheduled", ClassSession.starts_at <= now, ClassSession.ends_at > now)
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        return self.db.execute(query).all()

    def get_present_lesson(self, student_id: int, now: datetime) -> ClassSession | None:
        query = (
            select(ClassSession)
            .join(SessionAttendance, SessionAttendance.session_id == ClassSession.id)
            .where(SessionAttendance.student_id == student_id, ClassSession.status == "scheduled",
                   ClassSession.starts_at <= now, ClassSession.ends_at > now)
            .order_by(ClassSession.starts_at, ClassSession.id)
            .limit(1)
        )
        return self.db.scalar(query)

    def lock_lesson(self, session_id: int) -> ClassSession | None:
        # Student rows are already locked exclusively. Share the lesson with other students,
        # but block schedule changes and finalization until our presence is committed.
        return self.db.scalar(select(ClassSession).where(ClassSession.id == session_id).with_for_update(read=True))

    def check_in_state(self, student_id: int, lesson: ClassSession, now: datetime):
        return self.db.execute(_CHECK_IN_STATE, {
            "uid": student_id, "sid": lesson.id, "class_id": lesson.class_id, "at_time": now,
        }).one()

    def confirmed_absences(self, ids, session_ids):
        if not session_ids:
            return set()
        return set(self.db.execute(select(SessionAbsence.student_id, SessionAbsence.session_id).where(
            SessionAbsence.student_id.in_(ids), SessionAbsence.session_id.in_(session_ids),
            SessionAbsence.pending.is_(False),
        )))

    def get_roster_entry(self, session_id: int, student_id: int) -> SessionAbsence | None:
        return self.db.get(SessionAbsence, (session_id, student_id))

    def record_presence(self, session_id: int, student_id: int, pending_entry: SessionAbsence | None) -> None:
        if pending_entry is not None:
            self.db.delete(pending_entry)
        self.db.add(SessionAttendance(session_id=session_id, student_id=student_id))
