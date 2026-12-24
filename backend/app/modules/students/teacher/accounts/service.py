from sqlalchemy.exc import IntegrityError

from app.core.security import INITIAL_STUDENT_PASSWORD, hash_password

from .exceptions import AccountAccessChanged, LoginPhoneChanged, LoginPhoneTaken, StudentAccountNotFound
from .repository import StudentAccountRepository
from .schemas import StudentAccount


class StudentAccountService:
    def __init__(self, repository: StudentAccountRepository):
        self.repository = repository

    def _account(self, student_id: int, *, lock: bool = False):
        if lock and not self.repository.lock_management_access():
            raise AccountAccessChanged("Quyền hỗ trợ tài khoản đã thay đổi. Vui lòng tải lại.")
        account = self.repository.find(student_id, lock=lock)
        if account is None:
            raise StudentAccountNotFound("Không tìm thấy tài khoản học sinh.")
        return account

    def get(self, student_id: int) -> StudentAccount:
        return StudentAccount.model_validate(self._account(student_id))

    def change_phone(self, student_id: int, phone: str, expected_phone: str | None = None) -> StudentAccount:
        try:
            with self.repository.transaction():
                account = self._account(student_id, lock=True)
                if expected_phone is not None and expected_phone != account.phone_number:
                    raise LoginPhoneChanged("Số đăng nhập đã thay đổi. Hãy kiểm tra lại trước khi lưu.")
                if phone != account.phone_number:
                    if self.repository.has_other_phone(phone, student_id):
                        raise LoginPhoneTaken("Số điện thoại đã tồn tại")
                    self.repository.log("Sửa số đăng nhập", account, {"Điện thoại": [account.phone_number, phone]})
                    account.phone_number = phone
                    account.access_version += 1
                return StudentAccount.model_validate(account)
        except IntegrityError as error:
            # A simultaneous insert or phone change can win the unique constraint after our precheck.
            with self.repository.transaction():
                if self.repository.has_other_phone(phone, student_id):
                    raise LoginPhoneTaken("Số điện thoại đã tồn tại") from error
            raise

    def reset_password(self, student_id: int) -> StudentAccount:
        digest = hash_password(INITIAL_STUDENT_PASSWORD)
        with self.repository.transaction():
            account = self._account(student_id, lock=True)
            account.hashed_password = digest
            account.must_change_password = True
            account.failed_login_count = 0
            account.last_failed_login_at = None
            account.access_version += 1
            self.repository.log("Đặt lại mật khẩu", account)
            return StudentAccount.model_validate(account)

    def set_active(self, student_id: int, active: bool) -> StudentAccount:
        with self.repository.transaction():
            account = self._account(student_id, lock=True)
            if account.is_active and not active:
                account.access_version += 1
            if account.is_active != active:
                self.repository.log("Mở khóa" if active else "Khóa", account, {"Cho phép đăng nhập": [account.is_active, active]})
            account.is_active = active
            return StudentAccount.model_validate(account)
