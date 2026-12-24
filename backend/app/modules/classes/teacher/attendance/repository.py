from collections.abc import Collection, Sequence
from contextlib import contextmanager
from datetime import date, datetime

from sqlalchemy import DateTime, and_, case, func, literal, or_, select, tuple_, update
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session, aliased

from app.core import clock
from app.core.activity import record
from app.modules.classes.repository import assigned_students
from app.core.enums.user_role import TEACHING_STAFF
from app.models.assistant_shift import AssistantShift
from app.modules.schedule.teacher.shift_transfers.repository import duty_owner
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionAttendanceNote,
    SessionsTransfer,
)
from app.models.student import Student
from app.models.user import User
from app.modules.schedule.student.repository import (
    ScheduleRepository,
    enrollment_covers_session,
)

from .exceptions import AttendanceBusyError, AttendanceDeadlockError


class TeacherAttendanceRepository:
    def __init__(self, db: Session, assistant=None):
        self.db = db
        self.assistant = assistant

    def transaction(self):
        return self.db.begin()

    @contextmanager
    def addition_transaction(self):
        try:
            with self.transaction():
                yield
        except OperationalError as exc:
            # Only translate known MySQL lock errors after the entire transaction rolls back.
            code = exc.orig.args[0] if exc.orig.args else None
            if self.db.get_bind().dialect.name != "mysql" or code not in (1205, 1213):
                raise
            error = AttendanceDeadlockError if code == 1213 else AttendanceBusyError
            raise error() from exc

    def get_classes(self) -> Sequence[Class]:
        query = select(Class).order_by(Class.grade, Class.name, Class.id)
        if self.assistant is not None:
            query = query.where(Class.assistant_id == self.assistant)
        return self.db.scalars(query).all()

    def history_class_names(self, class_ids: set[int]) -> dict[int, str]:
        if not class_ids:
            return {}
        return dict(self.db.execute(select(Class.id, Class.name).where(Class.id.in_(class_ids))).all())

    def get_class(self, class_id: int) -> Class | None:
        group = self.db.get(Class, class_id)
        return group if self.assistant is None or group and group.assistant_id == self.assistant else None

    def grade_state(self, student_id: int):
        query = select(Student.grade, Student.promoted_at).where(Student.user_id == student_id)
        if self.assistant is not None:
            query = query.where(Student.user_id.in_(assigned_students(self.assistant, clock.center_local_now())))
        return self.db.execute(query).one_or_none()

    def grade_states(self, ids: set[int]):
        return {row.user_id: row for row in self.db.execute(
            select(Student.user_id, Student.grade, Student.promoted_at).where(Student.user_id.in_(ids))
        )}

    def get_student_enrollment_history(self, student_id: int):
        return self.db.execute(
            select(ClassEnrollment, Class.name).join(Class).where(ClassEnrollment.student_id == student_id)
            .order_by(ClassEnrollment.starts_at, ClassEnrollment.id)
        ).all()

    def get_student_transfer_history(self, student_id: int):
        original = aliased(ClassSession)
        replacement = aliased(ClassSession)
        from_class = aliased(Class)
        to_class = aliased(Class)
        return self.db.execute(
            select(from_class.name, to_class.name, replacement.starts_at).select_from(SessionsTransfer)
            .join(original, original.id == SessionsTransfer.original_session_id)
            .join(replacement, replacement.id == SessionsTransfer.replacement_sessions_id)
            .join(from_class, from_class.id == original.class_id)
            .join(to_class, to_class.id == replacement.class_id)
            .where(SessionsTransfer.student_id == student_id, SessionsTransfer.superseded_at.is_(None),
                   SessionsTransfer.requires_confirmation.is_(False), replacement.status == "scheduled",
                   original.id != replacement.id)
        ).all()

    def month_sessions(self, start: datetime, end: datetime, now: datetime):
        query = select(ClassSession).join(Class).where(
            ClassSession.status == "scheduled", ClassSession.starts_at >= start,
            ClassSession.starts_at < end, ClassSession.starts_at <= now,
        )
        if self.assistant is not None:
            query = query.where(Class.assistant_id == self.assistant)
        return self.db.scalars(query).all()

    def get_class_sessions(self, class_id: int) -> Sequence[ClassSession]:
        return self.db.scalars(
            select(ClassSession)
            .where(ClassSession.class_id == class_id, ClassSession.status == "scheduled")
            .order_by(ClassSession.starts_at, ClassSession.id)
        ).all()

    def get_ended_session_ids(self, now: datetime, limit: int) -> list[int]:
        return list(self.db.scalars(select(ClassSession.id).where(
            ClassSession.status == "scheduled", ClassSession.ends_at <= now, ClassSession.attendance_closed_at.is_(None),
        ).order_by(ClassSession.ends_at, ClassSession.id).limit(limit)))

    def _report_sessions(self, now: datetime, start: datetime | None):
        query = select(ClassSession.id).join(Class).where(
            ClassSession.status == "scheduled", ClassSession.starts_at <= now,
        )
        if self.assistant is not None:
            query = query.where(Class.assistant_id == self.assistant)
        if start is not None:
            weeks = select(Class.grade, ClassSession.teaching_week).join(ClassSession).where(
                ClassSession.status == "scheduled", ClassSession.starts_at >= start,
                ClassSession.starts_at <= now, ClassSession.teaching_week.is_not(None),
            )
            query = query.where(or_(ClassSession.starts_at >= start,
                                    tuple_(Class.grade, ClassSession.teaching_week).in_(weeks)))
        return query

    def get_report_results(self, now: datetime, start: datetime | None, student_id: int | set[int] | None):
        sessions = self._report_sessions(now, start)
        columns = (ClassSession.id, ClassSession.class_id, Class.grade, ClassSession.teaching_week, ClassSession.starts_at)
        present = select(*columns, SessionAttendance.student_id, literal(True)).join(Class).join(SessionAttendance)
        absent = select(*columns, SessionAbsence.student_id, literal(False)).join(Class).join(SessionAbsence).where(
            SessionAbsence.pending.is_(False),
        )
        if student_id is not None:
            ids = {student_id} if isinstance(student_id, int) else student_id
            present = present.where(SessionAttendance.student_id.in_(ids))
            absent = absent.where(SessionAbsence.student_id.in_(ids))
        return self.db.execute(present.where(ClassSession.id.in_(sessions)).union_all(
            absent.where(ClassSession.id.in_(sessions)),
        )).all()

    def get_unclosed_report_sessions(self, now: datetime, start: datetime | None, student_id: int | set[int] | None):
        query = select(ClassSession, Class.grade).join(Class).where(
            ClassSession.id.in_(self._report_sessions(now, start)),
            ClassSession.attendance_closed_at.is_(None),
            ClassSession.ends_at <= now,
        )
        if student_id is not None:
            ids = {student_id} if isinstance(student_id, int) else student_id
            enrolled_classes = select(ClassEnrollment.class_id).where(ClassEnrollment.student_id.in_(ids))
            transferred_sessions = select(SessionsTransfer.replacement_sessions_id).where(
                SessionsTransfer.student_id.in_(ids), SessionsTransfer.superseded_at.is_(None),
                SessionsTransfer.requires_confirmation.is_(False),
            )
            query = query.where(or_(ClassSession.class_id.in_(enrolled_classes), ClassSession.id.in_(transferred_sessions)))
        return self.db.execute(query).all()

    def lock_student(self, student_id: int) -> bool:
        return self.db.scalar(select(Student.user_id).where(Student.user_id == student_id).with_for_update()) is not None

    def get_session(self, session_id: int, *, lock: bool = False,
                    viewer: tuple[int, int] | None = None, read: bool = False) -> ClassSession | None:
        """Trợ giảng ghi điểm danh khi đang phụ trách buổi. `read`: trợ giảng chính của lớp được xem cả buổi
        đã đổi ca hoặc nhờ người khác làm thay."""
        query = select(ClassSession).where(ClassSession.id == session_id, ClassSession.status == "scheduled")
        if self.assistant is not None and lock:
            # The assistant query below also locks the joined class row. Take that lock first, in the
            # class -> session order used by class edits and assignment changes, so neither side deadlocks.
            class_id = self.db.scalar(select(ClassSession.class_id).where(ClassSession.id == session_id))
            if class_id is not None:
                self.db.scalar(select(Class.id).where(Class.id == class_id).with_for_update())
        if self.assistant is not None:
            query = query.join(Class).outerjoin(AssistantShift, AssistantShift.session_id == ClassSession.id).where(
                or_(duty_owner() == self.assistant, Class.assistant_id == self.assistant) if read
                else duty_owner() == self.assistant)
        if viewer is not None:
            teacher_id, version = viewer
            query = query.where(select(User.id).where(
                User.id == teacher_id, User.role.in_(TEACHING_STAFF), User.access_version == version,
                User.is_active.is_(True), User.must_change_password.is_(False),
            ).exists())
        return self.db.scalar(query.with_for_update() if lock else query)

    def duty_holder(self, session_id: int) -> tuple[int | None, str | None]:
        """Người đang phụ trách điểm danh buổi: trợ giảng nhận ca, hoặc trợ giảng chính của lớp."""
        row = self.db.execute(
            select(User.id, User.full_name)
            .select_from(ClassSession).join(Class, Class.id == ClassSession.class_id)
            .outerjoin(AssistantShift, AssistantShift.session_id == ClassSession.id)
            .join(User, User.id == duty_owner())
            .where(ClassSession.id == session_id)
        ).first()
        return (row.id, row.full_name) if row else (None, None)

    def get_started_sessions(self, session_ids: Collection[int], now: datetime) -> Sequence[ClassSession]:
        return self.db.scalars(select(ClassSession).where(
            ClassSession.id.in_(session_ids), ClassSession.status == "scheduled", ClassSession.starts_at <= now,
        )).all()

    def get_grade_students(self, grade: int):
        return self.db.execute(
            select(Student.user_id, User.full_name).join(User, User.id == Student.user_id)
            .where(Student.grade == grade).order_by(User.full_name, Student.user_id)
        ).all()

    def get_birth_dates(self, student_ids: Sequence[int]) -> dict[int, date | None]:
        rows = self.db.execute(
            select(Student.user_id, Student.date_of_birth).where(Student.user_id.in_(student_ids))
        )
        return {student_id: birth_date for student_id, birth_date in rows}

    def get_student_notes(self, session_id: int) -> dict[int, str]:
        rows = self.db.execute(
            select(SessionAttendanceNote.student_id, SessionAttendanceNote.note)
            .where(SessionAttendanceNote.session_id == session_id)
        )
        return {student_id: note for student_id, note in rows}

    def save_student_note(self, session_id: int, student_id: int, note: str) -> None:
        entry = self.db.get(SessionAttendanceNote, (session_id, student_id))
        if entry is None and note:
            self.db.add(SessionAttendanceNote(session_id=session_id, student_id=student_id, note=note))
        elif entry is not None:
            if note:
                entry.note = note
            else:
                self.db.delete(entry)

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
        return [tuple(row[1:]) for row in self.list_roster_additions([session_id], student_id=student_id)]

    def list_roster_additions(self, session_ids: Sequence[int], *, student_id: int | None = None):
        roster_id = func.coalesce(SessionsTransfer.replacement_sessions_id, SessionsTransfer.original_session_id)
        query = (
            select(roster_id, SessionsTransfer.student_id, User.full_name, SessionsTransfer.original_session_id,
                   SessionsTransfer.attendance_addition, SessionsTransfer.attendance_addition_undo)
            .join(User, User.id == SessionsTransfer.student_id)
            .where(SessionsTransfer.attendance_addition.is_not(None), SessionsTransfer.superseded_at.is_(None),
                   SessionsTransfer.requires_confirmation.is_(False),
                   roster_id.in_(session_ids))
        )
        if student_id is not None:
            query = query.where(SessionsTransfer.student_id == student_id)
        return self.db.execute(query).all()

    def find_closed_roster_entry(self, session_id: int, student_id: int) -> SessionAbsence | None:
        return self.db.get(SessionAbsence, (session_id, student_id))

    def get_assignments(self, session_id: int, now: datetime, *, student_id: int | None = None):
        return [tuple(row[1:]) for row in self.list_assignments([session_id], now, student_id=student_id)]

    def list_assignments(self, session_ids: Sequence[int], now: datetime, *, student_id: int | None = None):
        """Ca được xếp của từng buổi. Buổi đã kết thúc được xét tại lúc kết thúc, buổi khác xét tại `now`."""
        roster = aliased(ClassSession)
        at = case((roster.ends_at < now, roster.ends_at), else_=literal(now, DateTime))
        replacement = aliased(ClassSession)
        attended = aliased(ClassSession)
        attended_class = aliased(Class)
        current_id = func.coalesce(replacement.id, ClassSession.id)
        incoming_origins = select(SessionsTransfer.original_session_id).where(
            SessionsTransfer.replacement_sessions_id.in_(session_ids),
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
                attended.starts_at <= at,
                # A session the student was explicitly moved to stays open although later lessons were attended.
                # Only attendance from before this enrollment (entered late for the old class) moves them past it.
                or_(attended.teaching_week == ClassSession.teaching_week,
                    and_(attended.teaching_week > ClassSession.teaching_week,
                         or_(replacement.id.is_(None), attended.starts_at < ClassEnrollment.starts_at))),
                SessionAttendance.session_id != current_id,
            )
            .correlate(ClassEnrollment, Class, ClassSession, replacement, roster)
            .exists()
        )
        query = (
            select(roster.id, ClassEnrollment.student_id, User.full_name, ClassSession.id, current_id)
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
            .join(roster, or_(roster.id == ClassSession.id, roster.id == replacement.id))
            .where(
                roster.id.in_(session_ids),
                or_(ClassSession.id.in_(session_ids), ClassSession.id.in_(incoming_origins)),
                or_(ClassSession.status == "scheduled", replacement.id.is_not(None)),
                or_(ClassEnrollment.completed_through_teaching_week.is_(None),
                    ClassEnrollment.starts_at > at,
                    ClassEnrollment.ends_at <= at,
                    ~completed_since_transfer),
            )
            .distinct()
        )
        if student_id is not None:
            query = query.where(ClassEnrollment.student_id == student_id)
        return self.db.execute(query).all()

    def list_recorded_students(self, session_ids: Sequence[int], *, student_id: int | None = None):
        query = (
            select(SessionAttendance.session_id, SessionAttendance.student_id, User.full_name)
            .join(User, User.id == SessionAttendance.student_id)
            .where(SessionAttendance.session_id.in_(session_ids))
        )
        if student_id is not None:
            query = query.where(SessionAttendance.student_id == student_id)
        return self.db.execute(query).all()

    def get_closed_roster_entries(self, session_id: int, *, student_id: int | None = None):
        return [tuple(row[1:]) for row in self.list_closed_roster_entries([session_id], student_id=student_id)]

    def list_closed_roster_entries(self, session_ids: Sequence[int], *, student_id: int | None = None):
        query = (
            select(SessionAbsence.session_id, SessionAbsence.student_id, User.full_name, SessionAbsence.pending)
            .join(User, User.id == SessionAbsence.student_id)
            .where(SessionAbsence.session_id.in_(session_ids))
        )
        if student_id is not None:
            query = query.where(SessionAbsence.student_id == student_id)
        return self.db.execute(query).all()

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

    def record_reset(self, session_id: int, student_id: int, actor: tuple[int, str, str | None], present: bool):
        uid, role, ip = actor
        record(self.db, uid, role, "Điểm danh", "Đặt lại Chưa điểm danh sau chốt",
               f"Buổi #{session_id} · HS{student_id}", 204, ip,
               {"Điểm danh": ["Có mặt" if present else "Vắng", "Chưa điểm danh"]})

    def set_absence_entry(self, session_id: int, student_id: int, entry: SessionAbsence | None, *, pending: bool) -> None:
        if entry is None:
            self.db.add(SessionAbsence(session_id=session_id, student_id=student_id, pending=pending))
        else:
            entry.pending = pending

    def clear_absence_entry(self, entry: SessionAbsence) -> None:
        self.db.delete(entry)

    def remove_presence(self, presence: SessionAttendance, now: datetime) -> None:
        self.db.delete(presence)
        ScheduleRepository(self.db).rewind_transfer_progress(presence.student_id, now)

    def record_absences(self, session_id: int, student_ids: list[int]) -> None:
        self.db.add_all(SessionAbsence(session_id=session_id, student_id=student_id) for student_id in student_ids)

    def finalize_pending_absences(self, session_id: int, student_ids: list[int]) -> None:
        if not student_ids:
            return
        self.db.execute(update(SessionAbsence).where(
            SessionAbsence.session_id == session_id,
            SessionAbsence.student_id.in_(student_ids),
            SessionAbsence.pending.is_(True),
        ).values(pending=False))

    def remove_addition_attendance(self, session_id: int, student_id: int, now: datetime) -> None:
        presence = self.find_presence(session_id, student_id)
        if presence is not None:
            self.remove_presence(presence, now)
        entry = self.find_closed_roster_entry(session_id, student_id)
        if entry is not None:
            self.db.delete(entry)
