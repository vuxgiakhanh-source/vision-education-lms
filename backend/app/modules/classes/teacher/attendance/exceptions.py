class AttendanceSessionNotFoundError(Exception):
    pass


class AttendanceClassNotFoundError(Exception):
    pass


class AttendanceConflictError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.detail = {"code": code, "message": message}


class AttendanceStudentNotFoundError(Exception):
    """No student profile exists for the requested id."""
