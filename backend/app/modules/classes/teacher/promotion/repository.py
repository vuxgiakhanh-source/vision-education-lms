from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.student import Student
from app.models.user import User
from app.modules.classes.teacher.students.repository import ClassStudentsRepository


class PromotionRepository:
    def __init__(self, db: Session):
        self.db = db
        self.students = ClassStudentsRepository(db)

    def transaction(self):
        return self.db.begin()

    def promotable_students(self):
        """Khối 12 không có khối kế tiếp: cô dùng Kết thúc lớp."""
        return self.db.execute(
            select(Student.user_id, User.full_name, User.phone_number, Student.grade, Student.enrollment_version,
                   Student.promoted_at)
            .join(User, User.id == Student.user_id).where(Student.withdrawn_at.is_(None), Student.grade < 12)
            .order_by(Student.grade.desc(), User.full_name, Student.user_id)
        ).all()

    def lock_students(self, ids):
        return self.students.lock_students(ids)

    def unplaced_ids(self, ids, now):
        return self.students.unplaced_ids(ids, now)
