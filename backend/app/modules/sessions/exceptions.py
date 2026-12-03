class SessionNotFoundError(Exception):
    pass


class SessionTimeChangedError(Exception):
    """Giờ buổi dạy đã đổi sau khi cô mở lịch. `code` để giao diện biết cần tải lại lịch."""

    def __init__(self) -> None:
        super().__init__("Giờ buổi dạy đã thay đổi. Tải lại lịch trước khi xác nhận.")

    @property
    def detail(self) -> dict:
        return {"code": "SESSION_TIME_CHANGED", "message": str(self)}


class ScheduleChangeConflictError(Exception):
    """Lịch mới đụng buổi đã bắt đầu, đã điểm danh hoặc trùng giờ với buổi dạy khác."""


class InvalidScheduleChangeError(Exception):
    pass
