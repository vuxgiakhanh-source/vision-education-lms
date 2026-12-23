from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession
from app.models.student import Student
from app.models.user import FORMER_STUDENT, User
from app.modules.classes.repository import assigned_students, class_ends_at, class_open_at
from app.modules.schedule.student.permanent_transfers.repository import (
    PermanentTransferRepository,
)
from app.modules.schedule.student.repository import ScheduleRepository
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)


class EnrollmentRepository:
    def __init__(self, db: Session):
        self.db = db
        self.classes = PermanentTransferRepository(db)
        self.schedule = ScheduleRepository(db)
        self.temporary = TemporaryTransferRepository(db)

    def transaction(self):
        return self.db.begin()

    def student(self, student_id, lock=False):
        query = select(Student).where(Student.user_id == student_id, Student.user_id.in_(
            select(User.id).where(~User.phone_number.startswith(FORMER_STUDENT))))
        return self.db.scalar(query.with_for_update() if lock else query)

    def active_account(self, student_id):
        return self.db.scalar(select(User.is_active).where(User.id == student_id).with_for_update(read=True))

    def manages_student(self, assistant, student_id, now):
        return self.db.scalar(assigned_students(assistant, now).where(ClassEnrollment.student_id == student_id)) is not None

    def manages_class(self, assistant, class_id, now):
        return self.db.scalar(select(Class.id).where(
            Class.id == class_id, Class.assistant_id == assistant, Class.starts_at <= now, class_open_at(now),
        ).with_for_update(read=True)) is not None

    def enrollments(self, student_id, now, *, lock):
        query = select(ClassEnrollment).where(
            ClassEnrollment.student_id == student_id,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        )
        return self.db.scalars(query.with_for_update() if lock else query).all()

    def finished_ids(self, now, student_id=None):
        """Explicit outcomes take precedence. Legacy and expired classes keep the grade 12 rule."""
        latest = (select(ClassEnrollment.id).where(ClassEnrollment.student_id == Student.user_id)
                  .order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc())
                  .correlate(Student).limit(1).scalar_subquery())
        class_end = class_ends_at()
        query = (select(Student.user_id).join(ClassEnrollment, ClassEnrollment.id == latest)
                 .join(Class, Class.id == ClassEnrollment.class_id)
                 .where(Student.grade == Class.grade, Student.withdrawn_at.is_(None),
                          or_(ClassEnrollment.exit_kind == "finished",
                              (ClassEnrollment.exit_kind.is_(None) & (Class.grade == 12))),
                        Class.ends_at <= now, class_end <= now, ClassEnrollment.starts_at <= class_end,
                        or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at >= class_end)))
        if student_id is not None:
            query = query.where(Student.user_id == student_id)
        return set(self.db.scalars(query))

    def session_classes(self, ids):
        if not ids:
            return {}
        return dict(self.db.execute(select(ClassSession.id, Class.name).join(
            Class, Class.id == ClassSession.class_id).where(ClassSession.id.in_(ids))).all())

    def assign(self, student, target, now):
        self.assign_many([student.user_id], target, now)

    def assign_many(self, student_ids, target, now):
        # Giữ mốc lịch sử nếu cô xếp lớp mới trước khi tác vụ nền đóng ghi danh cũ.
        class_end = class_ends_at()
        expired = self.db.execute(select(ClassEnrollment, class_end).join(Class, Class.id == ClassEnrollment.class_id)
                                  .where(ClassEnrollment.student_id.in_(student_ids), Class.grade == 12,
                                         Class.ends_at <= now, class_end <= now,
                                         ClassEnrollment.starts_at <= now,
                                         or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now)))
        for enrollment, ended_at in expired:
            enrollment.ends_at = max(enrollment.starts_at, ended_at)
        completed = self.schedule.completed_weeks(student_ids, target.grade, now)
        self.db.add_all(ClassEnrollment(student_id=uid, class_id=target.id, starts_at=now,
                                        completed_through_teaching_week=completed.get(uid) or 0)
                        for uid in student_ids)
