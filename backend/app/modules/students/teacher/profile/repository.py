from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.student import Student
from app.models.user import User


class StudentProfileRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def find(self, student_id: int, *, lock: bool = False):
        query = select(User, Student).join(Student, Student.user_id == User.id).where(
            User.id == student_id, User.role == UserRole.STUDENT,
        )
        return self.db.execute(query.with_for_update() if lock else query).one_or_none()
