from sqlalchemy.orm import Session

from app.models.auth_session import AdminTotp
from app.models.user import User


class TwoFactorRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, user_id: int, *, lock: bool = False) -> AdminTotp | None:
        return self.db.get(AdminTotp, user_id, with_for_update=lock or None, populate_existing=True)

    def password_hash(self, user_id: int) -> str:
        with self.db.begin():
            return self.db.get(User, user_id).hashed_password

    def lock_user(self, user_id: int) -> User:
        return self.db.get(User, user_id, with_for_update=True, populate_existing=True)
