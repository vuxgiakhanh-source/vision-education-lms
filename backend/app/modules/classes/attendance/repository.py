from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance, SessionsTransfer
from app.models.student import Student
from app.models.user import User
from app.modules.schedule.student.repository import enrollment_covers_session


class TeacherAttendanceRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def get_classes(self) -> Sequence[Class]:
        return self.db.scalars(select(Class).order_by(Class.grade, Class.name, Class.id)).all()

    def get_class(self, class_id: int) -> Class | None:
        return self.db.get(Class, class_id)

    def get_class_sessions(self, class_id: int) -> Sequence[ClassSession]:
        return self.db.scalars(
            select(ClassSession)
            .where(ClassSession.class_id == class_id, ClassSession.status == "scheduled")
            .order_by(ClassSession.starts_at, ClassSession.id)
        ).all()

    def lock_student(self, student_id: int) -> bool:
        return self.db.scalar(select(Student.user_id).where(Student.user_id == student_id).with_for_update()) is not None

    def get_session(self, session_id: int, *, lock: bool = False) -> ClassSession | None:
        query = select(ClassSession).where(ClassSession.id == session_id, ClassSession.status == "scheduled")
        return self.db.scalar(query.with_for_update() if lock else query)

    def get_grade_students(self, grade: int):
        return self.db.execute(
            select(Student.user_id, User.full_name).join(User, User.id == Student.user_id)
            .where(Student.grade == grade).order_by(User.full_name, Student.user_id)
        ).all()

    def get_week_assignments(self, grade: int, week: int, *, student_id: int | None = None):
        replacement = aliased(ClassSession)
        query = (
            select(Student.user_id, ClassSession.id, func.coalesce(replacement.id, ClassSession.id))
            .select_from(ClassSession)
            .join(ClassEnrollment, enrollment_covers_session())
            .join(Student, Student.user_id == ClassEnrollment.student_id)
            .join(Class, Class.id == ClassSession.class_id)
            .outerjoin(SessionsTransfer, and_(
                SessionsTransfer.student_id == Student.user_id,
                SessionsTransfer.original_session_id == ClassSession.id,
                SessionsTransfer.superseded_at.is_(None),
                SessionsTransfer.requires_confirmation.is_(False),
            ))
            .outerjoin(replacement, and_(
                replacement.id == SessionsTransfer.replacement_sessions_id, replacement.status == "scheduled",
            ))
            .where(Class.grade == grade, Student.grade == grade,
                   ClassSession.teaching_week == week, ClassSession.status == "scheduled")
            .distinct()
        )
        if student_id is not None:
            query = query.where(Student.user_id == student_id)
        return self.db.execute(query).all()

    def get_week_presences(self, grade: int, week: int, *, student_id: int | None = None):
        query = (
            select(SessionAttendance.student_id, ClassSession.id, ClassSession.starts_at, ClassSession.ends_at, Class.name)
            .join(ClassSession, ClassSession.id == SessionAttendance.session_id)
            .join(Class, Class.id == ClassSession.class_id)
            .where(Class.grade == grade, ClassSession.teaching_week == week, ClassSession.status == "scheduled")
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        if student_id is not None:
            query = query.where(SessionAttendance.student_id == student_id)
        return self.db.execute(query).all()

    def get_roster_additions(self, session_id: int, *, student_id: int | None = None):
        query = (
            select(SessionsTransfer.student_id, User.full_name, SessionsTransfer.original_session_id,
                   SessionsTransfer.attendance_addition, SessionsTransfer.attendance_addition_undo)
            .join(User, User.id == SessionsTransfer.student_id)
            .where(SessionsTransfer.attendance_addition.is_not(None), SessionsTransfer.superseded_at.is_(None),
                   SessionsTransfer.requires_confirmation.is_(False),
                   func.coalesce(SessionsTransfer.replacement_sessions_id, SessionsTransfer.original_session_id) == session_id)
        )
        if student_id is not None:
            query = query.where(SessionsTransfer.student_id == student_id)
        return self.db.execute(query).all()

    def find_closed_roster_entry(self, session_id: int, student_id: int) -> SessionAbsence | None:
        return self.db.get(SessionAbsence, (session_id, student_id))

    def get_assignments(self, session_id: int, now: datetime, *, student_id: int | None = None):
        replacement = aliased(ClassSession)
        attended = aliased(ClassSession)
        attended_class = aliased(Class)
        current_id = func.coalesce(replacement.id, ClassSession.id)
        incoming_origins = select(SessionsTransfer.original_session_id).where(
            SessionsTransfer.replacement_sessions_id == session_id,
            SessionsTransfer.superseded_at.is_(None),
            SessionsTransfer.requires_confirmation.is_(False),
        )
        # A late attendance entry can advance an active enrollment created by a permanent transfer.
        completed_since_transfer = (
            select(SessionAttendance.student_id)
            .join(attended, attended.id == SessionAttendance.session_id)
            .join(attended_class, attended_class.id == attended.class_id)
            .where(
                SessionAttendance.student_id == ClassEnrollment.student_id,
                attended_class.grade == Class.grade,
                attended.starts_at <= now,
                attended.teaching_week >= ClassSession.teaching_week,
                SessionAttendance.session_id != current_id,
            )
            .correlate(ClassEnrollment, Class, ClassSession, replacement)
            .exists()
        )
        query = (
            select(ClassEnrollment.student_id, User.full_name, ClassSession.id, current_id)
            .select_from(ClassSession)
            .join(Class, Class.id == ClassSession.class_id)
            .join(ClassEnrollment, enrollment_covers_session())
            .join(User, User.id == ClassEnrollment.student_id)
            .outerjoin(SessionsTransfer, and_(
                SessionsTransfer.original_session_id == ClassSession.id,
                SessionsTransfer.student_id == ClassEnrollment.student_id,
                SessionsTransfer.superseded_at.is_(None),
                SessionsTransfer.requires_confirmation.is_(False),
            ))
            .outerjoin(replacement, and_(
                replacement.id == SessionsTransfer.replacement_sessions_id,
                replacement.status == "scheduled",
            ))
            .where(
                or_(ClassSession.id == session_id, ClassSession.id.in_(incoming_origins)),
                or_(ClassSession.id == session_id, replacement.id == session_id),
                or_(ClassSession.status == "scheduled", replacement.id.is_not(None)),
                or_(ClassEnrollment.completed_through_teaching_week.is_(None),
                    ClassEnrollment.starts_at > now,
                    ClassEnrollment.ends_at <= now,
                    ~completed_since_transfer),
            )
            .distinct()
        )
        if student_id is not None:
            query = query.where(ClassEnrollment.student_id == student_id)
        return self.db.execute(query).all()

    def get_recorded_students(self, session_id: int):
        query = (
            select(SessionAttendance.student_id, User.full_name)
            .join(User, User.id == SessionAttendance.student_id)
            .where(SessionAttendance.session_id == session_id)
        )
        return self.db.execute(query).all()

    def get_closed_roster_entries(self, session_id: int):
        return self.db.execute(
            select(SessionAbsence.student_id, User.full_name, SessionAbsence.pending)
            .join(User, User.id == SessionAbsence.student_id)
            .where(SessionAbsence.session_id == session_id)
        ).all()

    def get_session_labels(self, session_ids):
        query = (
            select(ClassSession.id, Class.name, ClassSession.starts_at)
            .join(Class, Class.id == ClassSession.class_id)
            .where(ClassSession.id.in_(session_ids))
        )
        return {session_id: f"{name} · {starts_at:%d/%m %H:%M}" for session_id, name, starts_at in self.db.execute(query)}

    def get_session_grade(self, session: ClassSession) -> int:
        return self.db.execute(select(Class.grade).where(Class.id == session.class_id)).scalar_one()

    def find_presence(self, session_id: int, student_id: int) -> SessionAttendance | None:
        return self.db.get(SessionAttendance, (session_id, student_id))

    def mark_present(self, session_id: int, student_id: int, entry: SessionAbsence | None = None) -> None:
        if entry is not None:
            self.db.delete(entry)
        self.db.add(SessionAttendance(session_id=session_id, student_id=student_id))

    def remove_presence(self, presence: SessionAttendance, *, closed: bool) -> None:
        if closed:
            entry = self.find_closed_roster_entry(presence.session_id, presence.student_id)
            if entry is None:
                self.db.add(SessionAbsence(session_id=presence.session_id, student_id=presence.student_id, pending=True))
            else:
                entry.pending = True
        self.db.delete(presence)

    def record_absences(self, session_id: int, student_ids: list[int]) -> None:
        self.db.add_all(SessionAbsence(session_id=session_id, student_id=student_id) for student_id in student_ids)

    def remove_addition_attendance(self, session_id: int, student_id: int) -> None:
        for entry in (self.find_presence(session_id, student_id), self.find_closed_roster_entry(session_id, student_id)):
            if entry is not None:
                self.db.delete(entry)
