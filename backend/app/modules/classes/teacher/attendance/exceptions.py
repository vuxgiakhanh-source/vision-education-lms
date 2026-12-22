class AttendanceSessionNotFoundError(Exception):
    pass


class AttendanceBusyError(Exception):
    """The attendance transaction was rolled back after lock contention."""

    def __init__(self):
        message = "Danh sách điểm danh đang được cập nhật. Vui lòng thử lại."
        super().__init__(message)
        self.detail = {"code": "ATTENDANCE_BUSY", "message": message}


class AttendanceDeadlockError(AttendanceBusyError):
    """InnoDB chose this transaction as the deadlock victim."""


class AttendanceClassNotFoundError(Exception):
    pass


class AttendanceConflictError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.detail = {"code": code, "message": message}


class AttendanceStudentNotFoundError(Exception):
    """No student profile exists for the requested id."""
