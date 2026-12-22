from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession
from app.models.student import Student
from app.models.user import User
from app.modules.notifications.repository import NotificationRepository
from app.modules.schedule.student.permanent_transfers.repository import (
    PermanentTransferRepository,
)
from app.modules.sessions.teacher.repository import ScheduleAdjustmentRepository


class ClassOverviewRepository:
    def __init__(self, db: Session):
        self.db = db
        self.transfers = PermanentTransferRepository(db)
        self.adjustments = ScheduleAdjustmentRepository(db)

    def transaction(self):
        return self.db.begin()

    def teacher_ids(self):
        # Finish this read before opening the write transaction. A nested SELECT
        # inside FOR UPDATE can establish a stale MySQL snapshot before the wait.
        with self.db.begin():
            return self.db.scalars(select(User.id).where(User.role.in_(TEACHING_STAFF))).all()

    def lock_schedule(self, teacher_ids):
        # Lock the same rows as move/swap in a consistent order.
        query = select(User.id).where(User.id.in_(teacher_ids)).order_by(User.id).with_for_update()
        return self.db.scalars(query).all()

    def active_assistants(self):
        return self.db.scalars(select(User.id).where(User.role == UserRole.TEACHING_ASSISTANT,
                                                     User.is_active.is_(True))).all()

    def classes(self):
        return self.db.scalars(select(Class).order_by(Class.grade.desc(), Class.name, Class.id)).all()

    def lock_class(self, class_id):
        return self.db.scalar(select(Class).where(Class.id == class_id).with_for_update())

    def active_count(self, class_id, now):
        return self.db.scalar(select(func.count(func.distinct(ClassEnrollment.student_id))).where(
            ClassEnrollment.class_id == class_id, ClassEnrollment.starts_at <= now,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        ))

    def counts(self, now):
        query = select(ClassEnrollment.class_id, func.count(func.distinct(ClassEnrollment.student_id))).join(
            Class, Class.id == ClassEnrollment.class_id,
        ).where(
            ClassEnrollment.starts_at <= now,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now,
                # Lớp đã kết thúc giữ sĩ số của lúc kết thúc.
                and_(Class.ends_at <= now, ClassEnrollment.ends_at >= Class.ends_at)),
        ).group_by(ClassEnrollment.class_id)
        return dict(self.db.execute(query).all())

    def sessions(self, start=None, end=None):
        query = select(ClassSession.class_id, ClassSession.starts_at, ClassSession.ends_at).where(
            ClassSession.status == "scheduled",
        )
        if start is not None:
            query = query.where(ClassSession.starts_at < end, ClassSession.ends_at > start)
        return self.db.execute(query.order_by(ClassSession.starts_at, ClassSession.id)).all()

    def _open_enrollments(self, class_id, now):
        return select(ClassEnrollment).where(
            ClassEnrollment.class_id == class_id,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        )

    def enrolled_ids(self, class_id, now):
        # Đọc trong transaction riêng, cùng lý do với teacher_ids().
        with self.db.begin():
            return {row.student_id for row in self.db.scalars(self._open_enrollments(class_id, now))}

    def lock_students(self, ids):
        return self.db.scalars(select(Student).where(Student.user_id.in_(ids))
                               .order_by(Student.user_id).with_for_update()).all()

    def lock_open_enrollments(self, class_id, now):
        return self.db.scalars(self._open_enrollments(class_id, now).with_for_update()).all()

    def lock_scheduled_sessions(self, class_id):
        return self.db.scalars(select(ClassSession).where(
            ClassSession.class_id == class_id, ClassSession.status == "scheduled",
        ).order_by(ClassSession.id).with_for_update()).all()

    def expired_class_ids(self, now):
        """Lớp đã qua ngày kết thúc mà còn học sinh. Lớp có buổi dời ra sau ngày đó thì chờ học xong."""
        with self.db.begin():
            return self.db.scalars(select(Class.id).where(
                Class.ends_at <= now,
                exists().where(ClassEnrollment.class_id == Class.id,
                               or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now)),
                ~exists().where(ClassSession.class_id == Class.id, ClassSession.status == "scheduled",
                                ClassSession.ends_at > now),
            ).order_by(Class.id)).all()

    def last_teaching_week(self, class_id):
        # Tính cả buổi đã nghỉ: số của buổi đó còn dành cho buổi bù.
        return self.db.scalar(select(func.max(ClassSession.teaching_week)).where(ClassSession.class_id == class_id)) or 0

    def insert(self, classroom, times):
        self.db.add(classroom)
        self.db.flush()
        self.add_sessions(classroom.id, times, 1)
        NotificationRepository(self.db).teacher_messages([
            (classroom.assistant_id, "schedule", "Bạn được phân công phụ trách lớp", classroom.name,
             "/teacher-schedule", None)
        ], classroom.assigned_at)

    def add_sessions(self, class_id, times, first_week):
        self.db.add_all(
            ClassSession(class_id=class_id, teaching_week=number, starts_at=start, ends_at=end,
                         topic="Chưa cập nhật nội dung", status="scheduled")
            for number, (start, end) in enumerate(times, first_week)
        )
