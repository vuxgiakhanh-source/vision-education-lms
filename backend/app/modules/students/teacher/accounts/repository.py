from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.activity import record
from app.core.enums.user_role import UserRole
from app.models.admin import AdminSettings
from app.core.system_settings import Options
from app.models.student import Student
from app.models.user import FORMER_STUDENT, User


class StudentAccountRepository:
    def __init__(self, db: Session, actor_id: int, role: UserRole, version: int, ip: str | None = None):
        self.db = db
        self.actor_id = actor_id
        self.role = role
        self.version = version
        self.ip = ip

    def lock_management_access(self) -> bool:
        # Same order as admin writes. Shared locks allow concurrent support requests.
        row = self.db.get(AdminSettings, 1, with_for_update={"read": True}, populate_existing=True)
        config = Options.model_validate(row.data) if row else Options()
        rights = {UserRole.TEACHER: config.teacher_rights,
                  UserRole.TEACHING_ASSISTANT: config.assistant_rights}.get(self.role)
        if not rights or not rights.accounts or not rights.manage:
            return False
        return self.db.scalar(select(User.id).where(
            User.id == self.actor_id, User.role == self.role, User.access_version == self.version,
            User.is_active.is_(True), User.must_change_password.is_(False),
        ).with_for_update(read=True)) is not None

    def log(self, action: str, account: User, changes: dict | None = None) -> None:
        record(self.db, self.actor_id, self.role.value, "Tài khoản", action,
               f"#{account.id} · {account.full_name}"[:255], 200, self.ip, changes)

    def transaction(self):
        return self.db.begin()

    def find(self, student_id: int, *, lock: bool = False) -> User | None:
        query = select(User).join(Student, Student.user_id == User.id).where(
            User.id == student_id, User.role == UserRole.STUDENT, ~User.phone_number.startswith(FORMER_STUDENT),
        )
        return self.db.scalar(query.with_for_update() if lock else query)

    def has_other_phone(self, phone: str, student_id: int) -> bool:
        query = select(User.id).where(User.phone_number == phone, User.id != student_id)
        return self.db.scalar(query) is not None
