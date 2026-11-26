class SessionInvalidError(Exception):
    """Không có phiên ghi nhớ hợp lệ: chưa có, hết hạn, đã thu hồi hoặc bị dùng lại sau khi đã đổi."""


class SessionAccountLockedError(Exception):
    """Tài khoản đã bị khóa: phiên ghi nhớ bị thu hồi, không cấp token mới."""
