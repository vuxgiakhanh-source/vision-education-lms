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


class SlotTakenError(ScheduleChangeConflictError):
    """Ca muốn dời tới đang có đúng một buổi của lớp khác: giao diện hỏi cô có tráo hai buổi không."""

    def __init__(self, other: dict) -> None:
        super().__init__(f"Ca này đang có buổi của lớp {other['class_name']}.")
        self.other = other

    @property
    def detail(self) -> dict:
        return {"code": "SLOT_TAKEN", "message": str(self), "other": self.other}


class FixedSlotTakenError(ScheduleChangeConflictError):
    """Khung cố định mới đang là lịch của đúng một lớp khác và mọi tuần đều tráo được: hỏi cô có tráo lịch hai lớp không."""

    def __init__(self, other: dict) -> None:
        super().__init__(f"Khung mới đang là lịch của lớp {other['class_name']}.")
        self.other = other

    @property
    def detail(self) -> dict:
        return {"code": "FIXED_SLOT_TAKEN", "message": str(self), "other": self.other}


class InvalidScheduleChangeError(Exception):
    pass


class SessionTopicChangedError(Exception):
    """Nội dung buổi đã được sửa ở nơi khác sau khi cô mở hộp sửa."""

    def __init__(self) -> None:
        super().__init__("Nội dung buổi học vừa được sửa ở nơi khác. Tải lại để xem bản mới trước khi sửa tiếp.")

    @property
    def detail(self) -> dict:
        return {"code": "SESSION_TOPIC_CHANGED", "message": str(self)}
