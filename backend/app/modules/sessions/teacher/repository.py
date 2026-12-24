from collections.abc import Sequence
from datetime import date, datetime, time

from sqlalchemy import Row, delete, exists, or_, select, update
from sqlalchemy.orm import Session, SessionTransaction, aliased

from app.core.enums.user_role import UserRole
from app.models.assistant_shift import AssistantShift
from app.models.classroom import Class
from app.modules.schedule.teacher.shift_transfers.repository import duty_owner
from app.models.payroll import WorkDecision
from app.models.schedule import (
    ClassSession,
    SessionAbsence,
    SessionAttendance,
    SessionAttendanceNote,
    SessionsTransfer,
)
from app.models.score_form import ScoreItem, ScoreMark
from app.models.user import User


class TeachingSessionRepository:
    def __init__(self, db: Session, assistant=None):
        self.db = db
        self.assistant = assistant

    def _scheduled_sessions(self):
        query = (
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
            .where(ClassSession.status == "scheduled")
        )

        if self.assistant is not None:
            query = query.outerjoin(AssistantShift, AssistantShift.session_id == ClassSession.id).where(
                duty_owner() == self.assistant).add_columns(AssistantShift.kind.label('duty'))
        return query

    def get_sessions_in_range(self, starts_from: datetime, starts_before: datetime) -> Sequence[Row]:
        statement = (
            self._scheduled_sessions()
            .where(ClassSession.starts_at >= starts_from, ClassSession.starts_at < starts_before)
            .order_by(ClassSession.starts_at, ClassSession.id)
        )
        return self.db.execute(statement).all()

    def get_next_session(self, now: datetime) -> Row | None:
        statement = (
            self._scheduled_sessions()
            .where(ClassSession.starts_at >= now)
            .order_by(ClassSession.starts_at, ClassSession.id)
            .limit(1)
        )
        return self.db.execute(statement).one_or_none()

    def get_session(self, session_id: int) -> Row | None:
        statement = self._scheduled_sessions().where(ClassSession.id == session_id)
        return self.db.execute(statement).one_or_none()

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def lock_topic_writer(self, _caller=None):
        # Serialize against timetable writers before looking up the possibly renumbered session.
        lock_center_teachers(self.db)

    def owns_class(self, class_id: int) -> bool:
        """Giáo viên sửa mọi lớp; trợ giảng chỉ lớp mình phụ trách chính."""
        return self.assistant is None or self.db.scalar(
            select(Class.assistant_id).where(Class.id == class_id)) == self.assistant

    def grade_lessons(self, grade, weeks, now, *, lock=False):
        if not weeks:
            return []
        query = (select(ClassSession, Class.name).join(Class, Class.id == ClassSession.class_id)
                 .where(Class.grade == grade, ClassSession.teaching_week.in_(weeks),
                        or_(Class.ends_at.is_(None), Class.ends_at > now))
                 .order_by(ClassSession.id))
        if lock:
            query = query.with_for_update()
        return self.db.execute(query).all()

    def active_grade(self, cid, now):
        return self.db.scalar(select(Class.grade).where(
            Class.id == cid, or_(Class.ends_at.is_(None), Class.ends_at > now)))

    def lock_scheduled_session(self, session_id: int) -> ClassSession | None:
        return self.db.scalar(
            select(ClassSession)
            .where(ClassSession.id == session_id, ClassSession.status == "scheduled")
            .with_for_update()
        )


def lock_center_teachers(db: Session) -> None:
    """Mọi thao tác ghi lịch khóa dòng giáo viên, kể cả khi trợ giảng gọi, để các lượt đổi lịch chạy lần lượt.

    Lịch học hằng tuần và thêm buổi khóa toàn bộ nhân sự theo thứ tự id, nên luôn gặp dòng giáo viên này trước.
    """
    db.scalars(select(User.id).where(User.role == UserRole.TEACHER).order_by(User.id).with_for_update()).all()


class ScheduleAdjustmentRepository:
    def __init__(self, db: Session, assistant: int | None = None):
        self.db = db
        self.assistant = assistant

    def owns_class(self, class_id: int) -> bool:
        """Giáo viên điều chỉnh mọi lớp; trợ giảng chỉ lớp mình phụ trách chính."""
        return self.assistant is None or self.db.scalar(
            select(Class.assistant_id).where(Class.id == class_id)) == self.assistant

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def find_makeup(self, cancelled_id: int) -> ClassSession | None:
        return self.db.scalar(select(ClassSession).where(ClassSession.makeup_for_session_id == cancelled_id))

    def lock_teacher(self, _caller: int | None = None) -> None:
        # Serialize writes for the center's sole teacher, whoever (teacher or assistant) makes the change.
        lock_center_teachers(self.db)

    def lock_affected_class_sessions(self, session_ids: Sequence[int]) -> dict[int, ClassSession]:
        selected = aliased(ClassSession)
        class_ids = select(selected.class_id).where(selected.id.in_(session_ids))
        # Lớp trước buổi học, cùng thứ tự với chuyển lớp cố định và kết thúc lớp.
        self.db.scalars(select(Class).where(Class.id.in_(class_ids)).order_by(Class.id).with_for_update()).all()
        sessions = self.db.scalars(
            select(ClassSession).where(
                ClassSession.class_id.in_(class_ids),
                ClassSession.status == "scheduled",
            )
            .order_by(ClassSession.id).with_for_update()
        )
        return {session.id: session for session in sessions}

    def lock_session(self, session_id: int) -> ClassSession | None:
        return self.db.scalar(
            select(ClassSession).where(ClassSession.id == session_id).with_for_update(),
            execution_options={"populate_existing": True},
        )

    def release_transfers_into(self, session_ids: Sequence[int], now: datetime) -> int:
        """Huỷ các lượt chuyển đang trỏ vào các buổi này; lịch học sinh tự quay về buổi gốc."""
        result = self.db.execute(
            update(SessionsTransfer)
            .where(
                SessionsTransfer.replacement_sessions_id.in_(session_ids),
                SessionsTransfer.superseded_at.is_(None),
            )
            .values(superseded_at=now)
        )
        return result.rowcount

    def add_session(self, session: ClassSession) -> None:
        self.db.add(session)
        self.db.flush()

    def move_transfers_from(self, old_session_id: int, new_session_id: int) -> None:
        """Chuyển các lượt đổi còn hiệu lực của buổi gốc sang buổi mới học cùng bài."""
        self.db.execute(
            update(SessionsTransfer)
            .where(
                SessionsTransfer.original_session_id == old_session_id,
                SessionsTransfer.superseded_at.is_(None),
            )
            .values(original_session_id=new_session_id)
            .execution_options(synchronize_session=False)
        )

    def has_attendance(self, session_id: int) -> bool:
        return self.any_attendance([session_id])

    def has_lesson_records(self, session_id: int) -> bool:
        """Buổi đã thật sự dạy: có học sinh có mặt, ghi chú học sinh hoặc đã có điểm.

        Phiếu điểm chỉ mới có đầu điểm thì đi theo buổi sang ngày mới, không chặn.
        """
        return self.has_attendance(session_id) or bool(self.db.scalar(select(or_(
            exists().where(SessionAttendanceNote.session_id == session_id),
            exists().where(ScoreMark.item_id == ScoreItem.id, ScoreItem.session_id == session_id),
        ))))

    def reopen_untaught(self, session: ClassSession) -> None:
        """Buổi chưa dạy được dời hoặc cho nghỉ: bỏ vắng tự ghi và công của buổi đó.

        Người phụ trách được ghi lại lúc đổi trợ giảng chỉ đúng với giờ cũ, nên buổi về theo phân công hiện tại của lớp.
        """
        self.db.execute(delete(SessionAbsence).where(SessionAbsence.session_id == session.id))
        self.db.execute(delete(WorkDecision).where(WorkDecision.session_id == session.id))
        self.db.execute(delete(AssistantShift).where(
            AssistantShift.session_id == session.id, AssistantShift.kind == "primary"))
        session.attendance_closed_at = None

    def any_attendance(self, session_ids: Sequence[int]) -> bool:
        return self.db.scalar(
            select(SessionAttendance.session_id)
            .where(SessionAttendance.session_id.in_(session_ids))
            .limit(1)
            .with_for_update()
        ) is not None

    def other_slots(self, starts_at: datetime, ends_at: datetime, excluded_ids: Sequence[int]):
        return self.db.execute(
            select(ClassSession.starts_at, ClassSession.ends_at)
            .where(ClassSession.status == "scheduled", ClassSession.id.not_in(excluded_ids),
                   ClassSession.starts_at < ends_at, ClassSession.ends_at > starts_at)
            .order_by(ClassSession.starts_at)
        ).all()

    def require_transfer_confirmation(self, session_ids: Sequence[int]) -> None:
        self.db.execute(
            update(SessionsTransfer)
            .where(
                SessionsTransfer.replacement_sessions_id.in_(session_ids),
                SessionsTransfer.superseded_at.is_(None),
            )
            .values(requires_confirmation=True)
        )

    def overlapping(self, starts_at: datetime, ends_at: datetime, excluded_ids: Sequence[int]):
        return self.db.execute(
            select(ClassSession.id, ClassSession.class_id, Class.name.label("class_name"),
                   ClassSession.starts_at, ClassSession.ends_at)
            .join(Class, Class.id == ClassSession.class_id)
            .where(ClassSession.status == "scheduled", ClassSession.id.not_in(excluded_ids),
                   ClassSession.starts_at < ends_at, ClassSession.ends_at > starts_at)
            .limit(2)
        ).all()

    def has_overlap(
        self, starts_at: datetime, ends_at: datetime, excluded_ids: Sequence[int]
    ) -> bool:
        return bool(self.db.scalar(select(exists().where(
            ClassSession.status == "scheduled",
            ClassSession.id.not_in(excluded_ids),
            ClassSession.starts_at < ends_at,
            ClassSession.ends_at > starts_at,
        ))))

    def extend_class_end(self, class_id: int, last_day: date) -> None:
        """Buổi học dời ra sau ngày kết thúc lớp thì lớp kéo dài tới hết ngày đó."""
        classroom = self.db.get(Class, class_id)
        if classroom.ends_at is not None and classroom.ends_at.date() < last_day:
            classroom.ends_at = datetime.combine(last_day, time(23, 59, 59))

    def class_ended(self, class_id: int, now: datetime) -> bool:
        ends_at = self.db.scalar(select(Class.ends_at).where(Class.id == class_id))
        return ends_at is not None and ends_at <= now

    def cancelled_without_makeup(self, class_id: int) -> Sequence[ClassSession]:
        """Buổi đã nghỉ mà tuần dạy đó chưa có buổi nào trong lịch, mới nhất của mỗi tuần."""
        scheduled_weeks = select(ClassSession.teaching_week).where(
            ClassSession.class_id == class_id, ClassSession.status == "scheduled",
            ClassSession.teaching_week.is_not(None),
        )
        rows = self.db.scalars(
            select(ClassSession)
            .where(
                ClassSession.class_id == class_id,
                ClassSession.status == "cancelled",
                ClassSession.teaching_week.is_not(None),
                ClassSession.teaching_week.not_in(scheduled_weeks),
            )
            .order_by(ClassSession.teaching_week, ClassSession.starts_at.desc(), ClassSession.id.desc())
        ).all()
        latest: dict[int, ClassSession] = {}
        for row in rows:
            latest.setdefault(row.teaching_week, row)
        return list(latest.values())
