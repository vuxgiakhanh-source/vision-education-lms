from collections.abc import Sequence
from datetime import datetime
from functools import lru_cache
from typing import NamedTuple

from sqlalchemy import Row, and_, bindparam, exists, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionsTransfer,
)
from app.models.student import Student


class SessionAssignment(NamedTuple):
    original: ClassSession
    current: ClassSession
    enrollment_id: int


class ScheduleWeekProgress(NamedTuple):
    enrollment_id: int
    completed_week: int


def enrollment_covers_session():
    return and_(
        ClassEnrollment.class_id == ClassSession.class_id,
        or_(ClassEnrollment.starts_at <= ClassSession.starts_at, ClassEnrollment.entry_session_id == ClassSession.id),
        or_(ClassEnrollment.completed_through_teaching_week.is_(None),
            ClassSession.teaching_week > ClassEnrollment.completed_through_teaching_week),
        or_(
            ClassEnrollment.ends_at.is_(None),
            ClassEnrollment.ends_at >= ClassSession.ends_at,
            exists().where(
                SessionAttendance.student_id == ClassEnrollment.student_id,
                SessionAttendance.session_id == ClassSession.id,
                ClassSession.starts_at < ClassEnrollment.ends_at,
            ).correlate(ClassSession, ClassEnrollment),
        ),
    )


class ScheduleRepository:
    def __init__(self, db: Session):
        self.db = db

    def get_student_grade(self, user_id: int) -> int | None:
        return (
            self.db.query(Student.grade)
            .filter(Student.user_id == user_id)
            .scalar()
        )

    def lock_grades(self, ids):
        return dict(self.db.execute(select(Student.user_id, Student.grade)
                                    .where(Student.user_id.in_(ids)).order_by(Student.user_id)
                                    .with_for_update()).all())

    def lock_enrollments(self, ids, student_ids, now):
        return {row.student_id: row for row in self.db.scalars(
            select(ClassEnrollment).where(ClassEnrollment.id.in_(ids), ClassEnrollment.student_id.in_(student_ids),
                                          ClassEnrollment.starts_at <= now,
                                          or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now))
            .order_by(ClassEnrollment.id).with_for_update()
        )}

    def lock_student_grade(self, student_id: int) -> int | None:
        return self.db.scalar(
            select(Student.grade).where(Student.user_id == student_id).with_for_update()
        )

    def get_enrolled_session_ids(
        self, student_id: int, session_ids: list[int], progress: ScheduleWeekProgress | None
    ) -> set[int]:
        statement = (
            select(ClassSession.id)
            .join(ClassEnrollment, self._session_matches_enrollment(student_id, progress))
            .where(ClassSession.id.in_(session_ids))
        )
        return set(self.db.scalars(statement))

    def get_student_transfers_for_sessions(
        self, student_id: int | set[int], session_ids: list[int], progress: ScheduleWeekProgress | None
    ):
        ids = {student_id} if isinstance(student_id, int) else student_id
        statement = (
            select(SessionsTransfer)
            .where(
                SessionsTransfer.student_id.in_(ids),
                SessionsTransfer.replacement_sessions_id.in_(
                    select(ClassSession.id).where(ClassSession.status == "scheduled")
                ),
                SessionsTransfer.superseded_at.is_(None),
                SessionsTransfer.requires_confirmation.is_(False),
                or_(
                    SessionsTransfer.original_session_id.in_(session_ids),
                    SessionsTransfer.replacement_sessions_id.in_(session_ids),
                ),
            )
        )
        if progress is not None:
            assert isinstance(student_id, int)
            completed_originals = (
                select(ClassSession.id)
                .join(ClassEnrollment, self._session_matches_enrollment(student_id, None))
                .where(~self._above_current_progress(progress))
            )
            statement = statement.where(SessionsTransfer.original_session_id.not_in(completed_originals))
        return self.db.scalars(statement).all()

    def has_student_attended(self, student_id: int, session_id: int) -> bool:
        statement = select(
            exists().where(
                SessionAttendance.student_id == student_id,
                SessionAttendance.session_id == session_id,
            )
        )
        return bool(self.db.scalar(statement))

    def get_relevant_attendances(
        self, student_id: int, grade: int, session_ids: list[int], teaching_weeks: set[int], now: datetime
    ) -> Sequence[Row[tuple[int, int | None]]]:
        statement = self._attendance_for_grade(student_id, grade, ClassSession, now).where(
            or_(ClassSession.id.in_(session_ids), ClassSession.teaching_week.in_(teaching_weeks))
        )
        return self.db.execute(statement).all()

    def get_completed_through_week(self, student_id: int, grade: int, now: datetime) -> int | None:
        return self.db.scalar(self._max_attended_teaching_week(student_id, grade, now))

    def completed_weeks(self, student_ids: Sequence[int], grade: int, now: datetime):
        query = self._grade_presences(grade, ClassSession, now).where(
            SessionAttendance.student_id.in_(student_ids),
        ).with_only_columns(SessionAttendance.student_id, func.max(ClassSession.teaching_week))
        return dict(self.db.execute(query.group_by(SessionAttendance.student_id)).all())

    def rewind_transfer_progress(self, student_id: int, now: datetime) -> None:
        enrollment = self.db.scalar(select(ClassEnrollment).where(
            ClassEnrollment.student_id == student_id,
            ClassEnrollment.completed_through_teaching_week > 0,
            ClassEnrollment.starts_at <= now,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        ).order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc()).limit(1).with_for_update())
        if enrollment is None:
            return
        grade = self.db.scalar(select(Class.grade).where(Class.id == enrollment.class_id))
        completed = self.get_completed_through_week(student_id, grade, enrollment.starts_at) or 0
        if completed >= enrollment.completed_through_teaching_week:
            return

        enrollment.completed_through_teaching_week = completed
        enrollment.entry_session_id = self.db.scalar(select(ClassSession.id).where(
            ClassSession.class_id == enrollment.class_id,
            ClassSession.status == "scheduled",
            ClassSession.teaching_week > completed,
            ClassSession.ends_at > enrollment.starts_at,
            or_(ClassSession.attendance_closed_at.is_(None), ClassSession.attendance_closed_at > enrollment.starts_at),
        ).order_by(ClassSession.starts_at, ClassSession.id).limit(1))

    def get_current_schedule_progress(
        self, student_id: int, grade: int, now: datetime
    ) -> ScheduleWeekProgress | None:
        row = self.db.execute(self._progress_query(), {
            "uid": student_id, "student_grade": grade, "at_time": now,
        }).first()
        if row is None or row[1] is None:
            return None
        return ScheduleWeekProgress(*row)

    @classmethod
    @lru_cache(maxsize=1)
    def _progress_query(cls):
        student_id, grade, now = bindparam("uid"), bindparam("student_grade"), bindparam("at_time")
        return (
            select(ClassEnrollment.id, cls._max_attended_teaching_week(student_id, grade, now).scalar_subquery())
            .where(
                ClassEnrollment.student_id == student_id,
                ClassEnrollment.completed_through_teaching_week.is_not(None),
                ClassEnrollment.starts_at <= now,
                or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
            )
            .order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc())
            .limit(1)
        )

    @classmethod
    def _max_attended_teaching_week(cls, student_id: int, grade: int, now: datetime):
        return cls._attendance_for_grade(student_id, grade, ClassSession, now).with_only_columns(
            func.max(ClassSession.teaching_week)
        )

    @staticmethod
    def _attendance_for_grade(student_id: int, grade: int, session, now: datetime):
        return ScheduleRepository._grade_presences(grade, session, now).where(
            SessionAttendance.student_id == student_id,
        )

    @staticmethod
    def _grade_presences(grade: int, session, now: datetime):
        classroom = aliased(Class)
        return (
            select(session.id, session.teaching_week)
            .select_from(SessionAttendance)
            .join(session, session.id == SessionAttendance.session_id)
            .join(classroom, classroom.id == session.class_id)
            .where(classroom.grade == grade,
                   session.starts_at <= now, session.status == "scheduled")
        )

    @staticmethod
    def _above_current_progress(progress: ScheduleWeekProgress):
        # An explicit makeup of an earlier lesson stays assigned although later lessons were attended.
        # Only attendance from before this enrollment (entered late for the old class) moves the student past it.
        target, earlier = aliased(ClassSession), aliased(ClassSession)
        earlier_class, enrolled_class = aliased(Class), aliased(Class)
        entered_late = select(SessionAttendance.student_id).join(
            earlier, earlier.id == SessionAttendance.session_id,
        ).join(earlier_class, earlier_class.id == earlier.class_id).join(
            enrolled_class, enrolled_class.id == ClassEnrollment.class_id,
        ).where(
            SessionAttendance.student_id == ClassEnrollment.student_id,
            earlier_class.grade == enrolled_class.grade, earlier.status == "scheduled",
            earlier.teaching_week > ClassSession.teaching_week, earlier.starts_at < ClassEnrollment.starts_at,
        ).correlate(ClassEnrollment, ClassSession).exists()
        moved = select(SessionsTransfer.student_id).join(
            target, target.id == SessionsTransfer.replacement_sessions_id,
        ).where(
            SessionsTransfer.student_id == ClassEnrollment.student_id,
            SessionsTransfer.original_session_id == ClassSession.id,
            SessionsTransfer.replacement_sessions_id != ClassSession.id,
            SessionsTransfer.superseded_at.is_(None), SessionsTransfer.requires_confirmation.is_(False),
            target.status == "scheduled",
        ).correlate(ClassEnrollment, ClassSession).exists()
        return or_(
            ClassEnrollment.id != progress.enrollment_id,
            ClassSession.teaching_week > progress.completed_week,
            and_(moved, ~entered_late),
        )

    @classmethod
    def _session_matches_enrollment(cls, student_id: int, progress: ScheduleWeekProgress | None):
        conditions = [
            ClassEnrollment.student_id == student_id,
            enrollment_covers_session(),
        ]
        if progress is not None:
            conditions.append(cls._above_current_progress(progress))
        return and_(*conditions)

    def get_first_unfinished_assignment(
        self, *, student_id: int, grade: int, now: datetime, end_exclusive: bool = False, makeup: bool = False, future_only: bool = False
    ) -> SessionAssignment | None:
        progress = self.get_current_schedule_progress(student_id, grade, now)
        params = dict(uid=student_id, student_grade=grade, at_time=now)
        if progress is not None:
            params.update(progress._asdict())
        statement = self._assignment_query(progress is not None, end_exclusive, makeup, future_only=future_only)
        row = self.db.execute(statement, params).first()
        return SessionAssignment(*row) if row is not None else None

    @classmethod
    @lru_cache(maxsize=8)
    def _assignment_query(cls, has_progress: bool, end_exclusive: bool, makeup: bool, *,
                          check_in: bool = False, batch: bool = False, future_only: bool = False):
        # Reuse only the SQL expression. Bind fresh values and read the current schedule on every call.
        student_id, grade, now = bindparam("uid"), bindparam("student_grade"), bindparam("at_time")
        if batch:
            student_id, grade = Student.user_id, Student.grade
        progress = ScheduleWeekProgress(bindparam("enrollment_id"), bindparam("completed_week")) if has_progress else None
        current_session = aliased(ClassSession)
        replacement = aliased(ClassSession)
        attended_session = aliased(ClassSession)
        has_attended_teaching_week = (
            cls._attendance_for_grade(student_id, grade, attended_session, now)
            .correlate(Student, current_session, ClassSession)
            .where(
                or_(
                    attended_session.id == current_session.id,
                    attended_session.teaching_week == ClassSession.teaching_week,
                ),
            )
            .exists()
        )
        columns = (current_session.id,) if check_in else (ClassSession, current_session, ClassEnrollment.id)
        statement = (
            select(*columns).select_from(ClassSession)
            .join(Class, ClassSession.class_id == Class.id)
            .join(ClassEnrollment, cls._session_matches_enrollment(student_id, progress))
            .outerjoin(
                SessionsTransfer,
                and_(
                    SessionsTransfer.original_session_id == ClassSession.id,
                    SessionsTransfer.student_id == student_id,
                    SessionsTransfer.superseded_at.is_(None),
                    SessionsTransfer.requires_confirmation.is_(False),
                ),
            )
            .outerjoin(replacement, and_(
                replacement.id == SessionsTransfer.replacement_sessions_id,
                replacement.status == "scheduled",
            ))
            .join(
                current_session,
                current_session.id
                == func.coalesce(replacement.id, ClassSession.id),
            )
            .where(
                Class.grade == grade,
                ~has_attended_teaching_week,
                current_session.status == "scheduled",
                ClassEnrollment.starts_at <= now,
                or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
            )
        )
        if future_only:
            statement = statement.where(current_session.starts_at > now, current_session.attendance_closed_at.is_(None))
        if makeup:
            available = aliased(ClassSession)
            available_class = aliased(Class)
            remaining_session = (
                select(available.id).join(available_class, available_class.id == available.class_id)
                .where(available_class.grade == grade, available.teaching_week == ClassSession.teaching_week,
                       available.status == "scheduled", available.ends_at > now,
                       available.attendance_closed_at.is_(None))
                .correlate(ClassSession).exists()
            )
            absence = select(SessionAbsence.pending).where(
                SessionAbsence.session_id == current_session.id, SessionAbsence.student_id == student_id,
            ).scalar_subquery()
            statement = statement.where(
                current_session.ends_at <= now, remaining_session,
                or_(absence.is_(False), and_(absence.is_(None), current_session.attendance_closed_at.is_(None))),
            ).order_by(current_session.ends_at.desc(), current_session.id, ClassSession.id)
        else:
            statement = statement.where(
                current_session.ends_at > now if end_exclusive else current_session.ends_at >= now,
            ).order_by(current_session.starts_at, current_session.id, ClassSession.id)
        if batch:
            statement = statement.correlate(Student)
        return statement.limit(1)

    @classmethod
    def batch_check_in_session(cls):
        return cls._assignment_query(False, True, False, check_in=True, batch=True).scalar_subquery()

    def simple_assignments(self, ids, now, *, end_exclusive, details=False, upcoming=False, future_only=False):
        # The individual path handles progress after transfers and attendance at a current lesson.
        progress = exists().where(ClassEnrollment.student_id == Student.user_id,
                                  ClassEnrollment.completed_through_teaching_week.is_not(None))
        present = exists().where(SessionAttendance.student_id == Student.user_id)
        ongoing = select(SessionAttendance.session_id).join(ClassSession).where(
            SessionAttendance.student_id == Student.user_id, ClassSession.status == "scheduled",
            ClassSession.starts_at <= now, ClassSession.ends_at > now,
        ).exists()
        first = self._assignment_query(False, end_exclusive, False, check_in=True, batch=True, future_only=future_only)
        columns = [Student.user_id, Student.grade, first.scalar_subquery().label("current_id")]
        if details:
            columns.extend([first.with_only_columns(ClassSession.id).scalar_subquery().label("original_id"),
                            first.with_only_columns(ClassEnrollment.id).scalar_subquery().label("enrollment_id")])
        future_entry = select(SessionAbsence.session_id).join(ClassSession).where(
            SessionAbsence.student_id == Student.user_id, ClassSession.starts_at > now,
            SessionAbsence.pending.is_(False),
        ).exists()
        return self.db.execute(select(*columns).where(
            Student.user_id.in_(ids), ~and_(progress, present), True if upcoming else ~ongoing, ~future_entry,
        ), {"at_time": now}).all()

    def homework_deadlines(self, ids, grade, now):
        rows = self.simple_assignments(ids, now, end_exclusive=True, details=True, upcoming=True, future_only=True)
        lessons = self.assignment_lessons(rows)
        deadlines = {row.user_id: (row.original_id, lessons[row.current_id][0].starts_at)
                     for row in rows if row.grade == grade and row.current_id in lessons}
        # Students with complex transfer/attendance progress need the same individual lookup as Upcoming.
        for uid in set(ids).difference(row.user_id for row in rows):
            lesson = self.get_first_unfinished_assignment(student_id=uid, grade=grade, now=now, future_only=True)
            if lesson is not None:
                deadlines[uid] = (lesson.original.id, lesson.current.starts_at)
        return deadlines

    def get_class_name(self, class_id: int) -> str:
        return self.db.execute(select(Class.name).where(Class.id == class_id)).scalar_one()

    def assignment_lessons(self, rows):
        ids = {row.current_id for row in rows if row.current_id is not None}
        return {session.id: (session, name, grade) for session, name, grade in self.db.execute(
            select(ClassSession, Class.name, Class.grade).join(Class, Class.id == ClassSession.class_id)
            .where(ClassSession.id.in_(ids)))}

    def check_in_session_id(self, student_id: int, grade: int, now: datetime, *, has_progress: bool) -> int | None:
        if has_progress:
            assignment = self.get_first_unfinished_assignment(
                student_id=student_id, grade=grade, now=now, end_exclusive=True,
            )
            return assignment.current.id if assignment else None
        query = self._assignment_query(False, True, False, check_in=True)
        return self.db.scalar(query, dict(uid=student_id, student_grade=grade, at_time=now))
