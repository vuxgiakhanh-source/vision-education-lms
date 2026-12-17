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


class SessionTopicChangedError(Exception):
    """Nội dung buổi đã được sửa ở nơi khác sau khi cô mở hộp sửa."""

    def __init__(self) -> None:
        super().__init__("Nội dung buổi học vừa được sửa ở nơi khác. Tải lại để xem bản mới trước khi sửa tiếp.")

    @property
    def detail(self) -> dict:
        return {"code": "SESSION_TOPIC_CHANGED", "message": str(self)}
