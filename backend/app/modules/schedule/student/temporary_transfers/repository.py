from collections.abc import Sequence
from datetime import datetime
from typing import Literal
from uuid import uuid4

from sqlalchemy import Select, exists, or_, select
from sqlalchemy.orm import Session, SessionTransaction, aliased

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionsTransfer,
)
from app.models.student import Student

from ..repository import ScheduleWeekProgress


class TemporaryTransferRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def without_pending(self, ids):
        pending = exists().where(SessionsTransfer.student_id == Student.user_id,
                                 SessionsTransfer.requires_confirmation.is_(True),
                                 SessionsTransfer.superseded_at.is_(None))
        return self.db.scalars(select(Student.user_id).where(Student.user_id.in_(ids), ~pending)).all()

    def managed_sessions(self, ids, assistant, *, lock=False):
        query = (select(ClassSession.id).join(Class, Class.id == ClassSession.class_id)
                 .where(ClassSession.id.in_(ids), Class.assistant_id == assistant)
                 .order_by(ClassSession.id))
        if not lock:
            return set(self.db.scalars(query))
        # The locking read covers the joined classes too. Share-lock them first, in the class -> session
        # order used by class edits, so a teacher ending a class or adding lessons cannot deadlock with it.
        classes = select(ClassSession.class_id).where(ClassSession.id.in_(ids))
        self.db.scalars(select(Class.id).where(Class.id.in_(classes)).order_by(Class.id).with_for_update(read=True)).all()
        return set(self.db.scalars(query.with_for_update(read=True)))

    def lock_sessions(self, session_ids: Sequence[int], *, shared: bool = False) -> None:
        statement = (
            select(ClassSession)
            .where(ClassSession.id.in_(session_ids))
            .order_by(ClassSession.id)
            .with_for_update(read=shared)
        )
        self.db.scalars(statement).all()

    def is_attendance_closed(self, session_id: int) -> bool:
        return self.db.scalar(select(ClassSession.attendance_closed_at).where(ClassSession.id == session_id)) is not None

    def record_source_absence_if_ended(self, student_id: int, session_id: int, now: datetime) -> None:
        session = self.db.get(ClassSession, session_id)
        if session is None or session.status != "scheduled" or session.ends_at > now or session.attendance_closed_at is not None:
            return
        key = (session_id, student_id)
        if self.db.get(SessionAttendance, key) is None and self.db.get(SessionAbsence, key) is None:
            self.db.add(SessionAbsence(session_id=session_id, student_id=student_id))

    def group_lessons(self, ids, original_id, current_id):
        attended = set(self.db.scalars(select(SessionAttendance.student_id).where(
            SessionAttendance.session_id == current_id, SessionAttendance.student_id.in_(ids))))
        return self.db.get(ClassSession, original_id), self.db.get(ClassSession, current_id), attended

    def set_group(self, ids, original_id, target_id):
        existing = {row.student_id: row for row in self.db.scalars(select(SessionsTransfer).where(
            SessionsTransfer.student_id.in_(ids), SessionsTransfer.original_session_id == original_id))}
        for uid in ids:
            row = existing.get(uid)
            if row is None:
                row = SessionsTransfer(student_id=uid, original_session_id=original_id)
                self.db.add(row)
            row.replacement_sessions_id = None if original_id == target_id else target_id
            row.superseded_at = None
            row.requires_confirmation = False
            row.attendance_addition = None
            row.attendance_addition_undo = None

    def set_replacement(
        self, student_id: int, original_session_id: int, replacement_session_id: int | None,
        *, attendance_addition: Literal["open", "closed"] | None = None, previous_session_id: int | None = None,
    ) -> None:
        transfer = self.db.get(SessionsTransfer, (student_id, original_session_id))
        previous = None
        if attendance_addition and transfer is not None:
            previous = {
                "replacement_sessions_id": transfer.replacement_sessions_id,
                "superseded_at": transfer.superseded_at.isoformat() if transfer.superseded_at else None,
                "requires_confirmation": transfer.requires_confirmation,
                "attendance_addition": transfer.attendance_addition,
                "attendance_addition_undo": transfer.attendance_addition_undo,
            }
        if transfer is None:
            transfer = SessionsTransfer(
                student_id=student_id, original_session_id=original_session_id
            )
            self.db.add(transfer)
        transfer.replacement_sessions_id = replacement_session_id
        transfer.superseded_at = None
        transfer.requires_confirmation = False
        transfer.attendance_addition = attendance_addition
        transfer.attendance_addition_undo = (
            {"id": uuid4().hex, "session_id": previous_session_id, "previous": previous}
            if attendance_addition else None
        )

    def lock_transfer(self, student_id: int, original_session_id: int) -> SessionsTransfer | None:
        return self.db.get(SessionsTransfer, (student_id, original_session_id), with_for_update=True, populate_existing=True)

    def restore_attendance_addition(self, transfer: SessionsTransfer) -> None:
        previous = transfer.attendance_addition_undo["previous"]
        if previous is None:
            self.db.delete(transfer)
            return
        transfer.replacement_sessions_id = previous["replacement_sessions_id"]
        superseded_at = previous["superseded_at"]
        transfer.superseded_at = datetime.fromisoformat(superseded_at) if superseded_at else None
        transfer.requires_confirmation = previous["requires_confirmation"]
        transfer.attendance_addition = previous["attendance_addition"]
        transfer.attendance_addition_undo = previous["attendance_addition_undo"]

    def list_pending_confirmations(
        self, student_id: int, grade: int, now: datetime, progress: ScheduleWeekProgress | None,
    ):
        statement = (
            self._confirmation_options(student_id, grade, now, progress)
            .where(SessionsTransfer.requires_confirmation.is_(True))
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        return self.db.execute(statement).all()

    def get_confirmation_option(
        self, student_id: int, grade: int, now: datetime, progress: ScheduleWeekProgress | None,
        original_id: int, target_id: int,
    ):
        return self.db.execute(
            self._confirmation_options(student_id, grade, now, progress).where(
                SessionsTransfer.original_session_id == original_id,
                ClassSession.id == target_id,
            )
        ).one_or_none()

    def _confirmation_options(
        self, student_id: int, grade: int, now: datetime, progress: ScheduleWeekProgress | None,
    ):
        original = aliased(ClassSession)
        attended = aliased(ClassSession)
        attended_class = aliased(Class)
        active_enrollment = exists().where(
            ClassEnrollment.student_id == student_id,
            ClassEnrollment.class_id == original.class_id,
            ClassEnrollment.starts_at <= now,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
            or_(ClassEnrollment.starts_at <= original.starts_at, ClassEnrollment.entry_session_id == original.id),
            or_(
                ClassEnrollment.completed_through_teaching_week.is_(None),
                original.teaching_week > ClassEnrollment.completed_through_teaching_week,
            ),
        )
        if progress is not None:
            active_enrollment = active_enrollment.where(
                or_(ClassEnrollment.id != progress.enrollment_id, original.teaching_week > progress.completed_week)
            )
        attended_week = (
            select(SessionAttendance.session_id)
            .join(attended, attended.id == SessionAttendance.session_id)
            .join(attended_class, attended_class.id == attended.class_id)
            .where(
                SessionAttendance.student_id == student_id,
                attended_class.grade == grade,
                attended.teaching_week == original.teaching_week,
                attended.starts_at <= now,
            )
            .exists()
        )
        return (
            select(SessionsTransfer, ClassSession, Class.name)
            .join(original, original.id == SessionsTransfer.original_session_id)
            .join(ClassSession, ClassSession.id == SessionsTransfer.replacement_sessions_id)
            .join(Class, Class.id == ClassSession.class_id)
            .where(
                SessionsTransfer.student_id == student_id,
                SessionsTransfer.superseded_at.is_(None),
                Class.grade == grade,
                ClassSession.teaching_week == original.teaching_week,
                ClassSession.status == "scheduled",
                ClassSession.attendance_closed_at.is_(None),
                or_(original.attendance_closed_at.is_(None), original.attendance_closed_at == original.ends_at),
                ClassSession.ends_at > now,
                active_enrollment,
                ~attended_week,
            )
        )

    def list_student_options(
        self, *, grade: int, teaching_week: int, now: datetime, current_session_id: int,
    ) -> Sequence[tuple[ClassSession, str]]:
        statement = (
            self._replacement_sessions(grade, teaching_week, now, include_ended=False)
            .add_columns(Class.name)
            .where(ClassSession.id != current_session_id)
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        return [(session, name) for session, name in self.db.execute(statement)]

    def list_replacement_sessions(
        self,
        *,
        grade: int,
        teaching_week: int | None,
        now: datetime,
        excluded_session_ids: Sequence[int],
        include_ended: bool = False,
    ) -> Sequence[ClassSession]:
        if teaching_week is None:
            return []

        statement = (
            self._replacement_sessions(grade, teaching_week, now, include_ended=include_ended)
            .where(ClassSession.id.not_in(excluded_session_ids))
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        return self.db.scalars(statement).all()

    def get_replacement_session(
        self, *, session_id: int, grade: int, teaching_week: int, now: datetime, include_ended: bool = False
    ) -> ClassSession | None:
        statement = self._replacement_sessions(grade, teaching_week, now, include_ended=include_ended).where(
            ClassSession.id == session_id
        )
        return self.db.scalars(statement).one_or_none()

    def _replacement_sessions(
        self, grade: int, teaching_week: int, now: datetime, *, include_ended: bool
    ) -> Select[tuple[ClassSession]]:
        statement = (
            select(ClassSession)
            .join(Class, ClassSession.class_id == Class.id)
            .where(
                Class.grade == grade,
                ClassSession.teaching_week == teaching_week,
                ClassSession.status == "scheduled",
            )
        )
        if not include_ended:
            statement = statement.where(ClassSession.attendance_closed_at.is_(None), ClassSession.ends_at > now)
        return statement
