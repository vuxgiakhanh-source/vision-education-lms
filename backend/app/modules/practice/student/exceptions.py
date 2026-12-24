"""Lỗi nghiệp vụ của Tự luyện. `detail` cùng dạng {"code", "message"} với Phòng thi ảo để giao diện xử lý chung."""


class PracticeError(Exception):
    code = "practice_error"

    @property
    def detail(self) -> dict:
        return {"code": self.code, "message": str(self)}


class PracticeNotFound(PracticeError):
    code = "practice_not_found"  # 404: đề không mở cho em luyện, hoặc lượt không phải của em


class PracticePaperClosed(PracticeError):
    code = "practice_paper_closed"  # 410: đề vừa thôi mở cho luyện (cô dùng lại cho kỳ thi, em đổi khối...)


class PracticeAttemptClosed(PracticeError):
    code = "practice_attempt_closed"  # 410: lượt đã nộp, đã hết giờ hoặc đã hủy

    def __init__(self, message: str, status: str) -> None:
        super().__init__(message)
        self.status = status

    @property
    def detail(self) -> dict:
        return {**super().detail, "status": self.status}


class PracticeLabelConflict(PracticeError):
    code = "labels_conflict"  # 409: nhãn đã đổi ở máy khác hoặc loại đề không còn


class PracticeKeyConflict(PracticeError):
    code = "answer_key_conflict"  # 409: đáp án câu này vừa đổi ở máy khác


class PracticeVersionConflict(PracticeError):
    code = "version_conflict"  # 409: bản lưu trên máy chủ đã khác bản máy đang giữ

    def __init__(self, server_answers: dict, server_version: int) -> None:
        super().__init__("Bản lưu trên máy chủ đã khác.")
        self.server_answers = server_answers
        self.server_version = server_version

    @property
    def detail(self) -> dict:
        return {**super().detail, "server_answers": self.server_answers, "server_version": self.server_version}
