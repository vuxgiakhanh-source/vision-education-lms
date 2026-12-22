from app.core.security import (
    hash_password,
    validate_new_password_length,
    verify_password,
)
from app.database.database import DbSession
from app.modules.auth.login.service import create_login_response
from app.modules.auth.session.repository import SessionRepository
from app.modules.auth.session.service import SessionService

from .exceptions import (
    EmptyNewPasswordException,
    IncorrectCurrentPasswordError,
    LoginVersionChanged,
    PasswordUnchangedException,
    UserLockedException,
    UserNotFoundException,
)
from .repository import ChangePasswordRepository
from .schemas import ChangePasswordRequest, ChangePasswordResponse


class ChangePasswordService:
    def __init__(self, repository: ChangePasswordRepository, sessions: SessionService):
        self.repository = repository
        self.sessions = sessions

    def change_password(self, request: ChangePasswordRequest, user_id: int, refresh_token: str | None = None,
                        *, access_version: int | None = None):
        if not request.new_password.strip():
            raise EmptyNewPasswordException()
        user = self.repository.password_snapshot(user_id)
        if not user:
            raise UserNotFoundException()
        if not user.is_active:
            raise UserLockedException()
        if access_version is not None and user.access_version != access_version:
            raise LoginVersionChanged()
        if not user.must_change_password and (
            not request.current_password or not verify_password(request.current_password, user.hashed_password)
        ):
            raise IncorrectCurrentPasswordError()
        if verify_password(request.new_password, user.hashed_password):
            raise PasswordUnchangedException()
        validate_new_password_length(request.new_password)
        new_hashed_password = hash_password(request.new_password)
        with self.repository.locked_account(user_id) as current:
            if current is None:
                raise UserNotFoundException()
            if not current.is_active:
                raise UserLockedException()
            if (current.access_version != user.access_version or current.hashed_password != user.hashed_password
                    or current.must_change_password != user.must_change_password):
                raise LoginVersionChanged()
            current.hashed_password = new_hashed_password
            current.must_change_password = False
            current.access_version += 1
            session = self.sessions.replace_after_password_change(user_id, user.access_version, refresh_token)
            result = ChangePasswordResponse(
                message="Đổi mật khẩu thành công", access_token=create_login_response(current).access_token,
            )
        return result, session


def get_change_password_service(db: DbSession):
    repository = ChangePasswordRepository(db)
    return ChangePasswordService(repository, SessionService(SessionRepository(db)))
