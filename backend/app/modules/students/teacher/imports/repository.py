from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.student import Student, StudentImportReceipt
from app.models.user import User
from app.modules.schedule.student.permanent_transfers.repository import (
    PermanentTransferRepository,
)

from .schemas import StudentLine


class ImportRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def lock_importer(self, teacher_id: int):
        self.db.scalar(select(User.id).where(User.id == teacher_id).with_for_update())

    def receipt(self, teacher_id: int, input_digest: str) -> StudentImportReceipt | None:
        return self.db.get(StudentImportReceipt, (teacher_id, input_digest))

    def record_import(self, teacher_id: int, input_digest: str, fingerprint: str, rows: list[StudentLine]):
        self.db.add(StudentImportReceipt(teacher_id=teacher_id, input_digest=input_digest, fingerprint=fingerprint,
                                         class_ids=[row.class_id for row in rows]))

    def lock_destinations(self, rows):
        ids = {row.class_id for row in rows if row.class_id is not None}
        if ids:
            self.db.scalars(select(Class.id).where(Class.id.in_(ids))
                            .order_by(Class.id).with_for_update()).all()

    def classes(self, now, *, assistant=None):
        query = select(Class).where(Class.starts_at <= now, or_(Class.ends_at.is_(None), Class.ends_at > now))
        if assistant is not None:
            query = query.where(Class.assistant_id == assistant)
        query = query.order_by(Class.id)
        return list(self.db.scalars(query))

    def manages_import(self, assistant, class_ids):
        ids = set(class_ids)
        if None in ids:
            return False
        rows = self.db.scalars(select(Class.id).where(
            Class.id.in_(ids), Class.assistant_id == assistant,
        ).order_by(Class.id).with_for_update(read=True))
        return set(rows) == ids

    def counts(self, ids, now):
        return PermanentTransferRepository(self.db).get_enrollment_counts(ids, now)

    def lock_class(self, class_id: int):
        return self.db.scalar(select(Class).where(Class.id == class_id).with_for_update())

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
                                parent_phone=row.parent or None, date_of_birth=row.date_of_birth)
                        for user, row in zip(users, rows, strict=True))
        self.db.flush()
        self.db.add_all(ClassEnrollment(student_id=user.id, class_id=row.class_id, starts_at=now.replace(microsecond=0))
                        for user, row in zip(users, rows, strict=True) if row.class_id)
        return [user.id for user in users]
