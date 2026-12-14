from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.student import Student
from app.models.user import User
from app.modules.schedule.student.permanent_transfers.repository import PermanentTransferRepository
from .schemas import StudentLine


class ImportRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def classes(self, now, lock=False):
        query = select(Class).where(Class.starts_at <= now, or_(Class.ends_at.is_(None), Class.ends_at > now))
        query = query.order_by(Class.id)
        return list(self.db.scalars(query.with_for_update() if lock else query))

    def counts(self, ids, now):
        return PermanentTransferRepository(self.db).get_enrollment_counts(ids, now)

    def schools(self):
        return list(self.db.scalars(select(Student.school_name).where(Student.school_name.is_not(None))
                                    .distinct().order_by(Student.school_name)))

    def existing(self, phones):
        return set(self.db.scalars(select(User.phone_number).where(User.phone_number.in_(phones))))

    def insert(self, rows: list[StudentLine], hashes: list[str], now):
        users = [User(full_name=row.name, phone_number=row.phone, hashed_password=digest,
                      role=UserRole.STUDENT, must_change_password=True, is_active=True)
                 for row, digest in zip(rows, hashes, strict=True)]
        self.db.add_all(users)
        self.db.flush()
        self.db.add_all(Student(user_id=user.id, grade=int(row.grade), school_name=row.school,
                                parent_phone=row.parent or None)
                        for user, row in zip(users, rows, strict=True))
        self.db.flush()
        self.db.add_all(ClassEnrollment(student_id=user.id, class_id=row.class_id, starts_at=now)
                        for user, row in zip(users, rows, strict=True) if row.class_id)

    def directory(self, now):
        current = (select(Class.name).select_from(ClassEnrollment).join(Class, Class.id == ClassEnrollment.class_id)
                   .where(ClassEnrollment.student_id == Student.user_id, ClassEnrollment.starts_at <= now,
                          or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now))
                   .order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc())
                   .correlate(Student).limit(1).scalar_subquery())
        query = (select(User.id, User.full_name, User.phone_number, Student.parent_phone,
                        Student.school_name, Student.grade, current.label("classroom"))
                 .select_from(Student).join(User, User.id == Student.user_id)
                 .order_by(User.id.desc()))
        return [dict(row) for row in self.db.execute(query).mappings()]
