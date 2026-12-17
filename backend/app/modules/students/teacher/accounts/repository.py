from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.student import Student
from app.models.user import User


class StudentAccountRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def find(self, student_id: int, *, lock: bool = False) -> User | None:
        query = select(User).join(Student, Student.user_id == User.id).where(
            User.id == student_id, User.role == UserRole.STUDENT,
        )
        return self.db.scalar(query.with_for_update() if lock else query)

    def has_other_phone(self, phone: str, student_id: int) -> bool:
        query = select(User.id).where(User.phone_number == phone, User.id != student_id)
        return self.db.scalar(query) is not None
