from .exceptions import (
    EmptyNewPasswordException,
    IncorrectCurrentPasswordError,
    LoginVersionChanged,
    PasswordUnchangedException,
    UserLockedException,
    UserNotFoundException,
)
from .schemas import ChangePasswordRequest, ChangePasswordResponse
from .repository import ChangePasswordRepository
from app.core.security import hash_password, validate_new_password_length, verify_password
from app.database.database import DbSession
from app.modules.auth.session.repository import SessionRepository
from app.modules.auth.session.service import SessionService


class ChangePasswordService:
    def __init__(self, repository: ChangePasswordRepository, sessions: SessionService | None = None):
        self.repository = repository
        self.sessions = sessions

    def change_password(self, request: ChangePasswordRequest, user_id: int, refresh_token: str | None = None,
                        *, access_version: int | None = None):
        if not request.new_password.strip():
            raise EmptyNewPasswordException()
        user = self.repository.find_user_by_id(user_id)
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
        if self.sessions is not None:
            # Cùng transaction với mật khẩu mới (repository commit): không có lúc mật khẩu đã đổi mà máy cũ còn phiên.
            self.sessions.revoke_user(user_id, keep_raw_token=refresh_token)
        self.repository.change_password(user, new_hashed_password)
        return create_change_password_response()
def create_change_password_response() -> ChangePasswordResponse:
    return ChangePasswordResponse(message="Đổi mật khẩu thành công")
#Để ở cuối
def get_change_password_service(db: DbSession):
    repository = ChangePasswordRepository(db)
    return ChangePasswordService(repository, SessionService(SessionRepository(db)))
