from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.auth_session import RefreshToken
from app.models.user import User


@dataclass(frozen=True)
class SessionAccount:
    id: int
    role: UserRole
    is_active: bool
    must_change_password: bool
    access_version: int


class SessionRepository:
    def __init__(self, db: Session):
        self.db = db

    def add(self, token: RefreshToken) -> RefreshToken:
        self.db.add(token)
        self.db.flush()
        return token

    def lock_by_hash(self, token_hash: str) -> RefreshToken | None:
        # Khóa dòng: hai tab cùng làm mới bằng một token thì tab sau chờ tab trước đổi xong rồi mới xét.
        return self.db.scalars(
            select(RefreshToken).where(RefreshToken.token_hash == token_hash).with_for_update()
        ).first()

    def get_account(self, user_id: int) -> SessionAccount | None:
        row = self.db.execute(
            select(User.id, User.role, User.is_active, User.must_change_password, User.access_version).where(User.id == user_id)
        ).mappings().one_or_none()
        return SessionAccount(**row) if row is not None else None

    def revoke_family(self, family: str, now: datetime) -> None:
        self.db.execute(
            update(RefreshToken)
            .where(RefreshToken.family == family, self._refreshable())
            .values(revoked_at=func.coalesce(RefreshToken.revoked_at, now), replaced_by_id=None)
        )

    def revoke_user(self, user_id: int, now: datetime, keep_family: str | None = None) -> None:
        statement = update(RefreshToken).where(RefreshToken.user_id == user_id, self._refreshable())
        if keep_family is not None:
            statement = statement.where(RefreshToken.family != keep_family)
        self.db.execute(statement.values(revoked_at=func.coalesce(RefreshToken.revoked_at, now), replaced_by_id=None))

    @staticmethod
    def _refreshable():
        return or_(RefreshToken.revoked_at.is_(None), RefreshToken.replaced_by_id.is_not(None))

    def family_of(self, token_hash: str, user_id: int) -> str | None:
        return self.db.scalar(
            select(RefreshToken.family).where(RefreshToken.token_hash == token_hash, RefreshToken.user_id == user_id)
        )
