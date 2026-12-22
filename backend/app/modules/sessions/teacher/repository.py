from collections.abc import Sequence
from datetime import date, datetime, time

from sqlalchemy import Row, exists, select, update
from sqlalchemy.orm import Session, SessionTransaction, aliased

from app.models.assistant_shift import AssistantShift
from app.models.classroom import Class
from app.modules.schedule.teacher.shift_transfers.repository import duty_owner
from app.models.schedule import ClassSession, SessionAttendance, SessionsTransfer
from app.models.user import User


class TeachingSessionRepository:
    def __init__(self, db: Session, assistant=None):
        self.db = db
        self.assistant = assistant

    def _scheduled_sessions(self):
        query = (
            select(
                ClassSession.id,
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
        statement = self._scheduled_sessions().add_columns(ClassSession.class_id).where(ClassSession.id == session_id)
        return self.db.execute(statement).one_or_none()

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def lock_scheduled_session(self, session_id: int) -> ClassSession | None:
        return self.db.scalar(
            select(ClassSession)
            .where(ClassSession.id == session_id, ClassSession.status == "scheduled")
            .with_for_update()
        )


class ScheduleAdjustmentRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def find_makeup(self, cancelled_id: int) -> ClassSession | None:
        return self.db.scalar(select(ClassSession).where(ClassSession.makeup_for_session_id == cancelled_id))

    def lock_teacher(self, teacher_id: int) -> None:
        # Both adjustment endpoints serialize writes for the center's sole teacher.
        self.db.scalar(select(User.id).where(User.id == teacher_id).with_for_update())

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
