class SecondFactorRequired(Exception):
    """Mật khẩu đúng nhưng tài khoản admin còn cần mã từ ứng dụng xác thực."""


class SecondFactorRejected(Exception):
    """Mã sai, hết hạn hoặc đã dùng."""

    def __init__(self, user_id: int | None = None):
        super().__init__("Mã xác thực không đúng hoặc đã hết hạn.")
        self.user_id = user_id


class TwoFactorConflict(Exception):
    pass


class WrongPassword(Exception):
    pass
