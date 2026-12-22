from contextlib import contextmanager

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.user import User


class ChangePasswordRepository:
    def __init__(self, db: Session):
        self.db = db

    def password_snapshot(self, user_id: int):
        # Trả kết nối trước khi kiểm tra và băm mật khẩu.
        with self.db.begin():
            return self.db.execute(select(
                User.hashed_password, User.is_active, User.access_version, User.must_change_password,
            ).where(User.id == user_id)).one_or_none()

    @contextmanager
    def locked_account(self, user_id: int):
        with self.db.begin():
            yield self.db.get(User, user_id, with_for_update=True, populate_existing=True)
