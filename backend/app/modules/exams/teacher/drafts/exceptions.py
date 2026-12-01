class DraftNotFoundError(Exception):
    pass


class DraftGoneError(Exception):
    pass


class DraftConflictError(Exception):
    pass


class InvalidDraftAudienceError(Exception):
    pass


class InvalidDraftFieldsError(Exception):
    pass


class DraftSourceUnavailableError(Exception):
    pass


class PaperUnavailableError(Exception):
    """Đề đã chọn không tồn tại hoặc không thuộc giáo viên. Tách khỏi DraftNotFoundError để giao diện không hiểu
    nhầm thành "bản nháp đã mất" (cùng mã 404 trước đây). `code` cho giao diện tô đỏ đúng ô chọn đề."""

    @property
    def detail(self) -> dict:
        return {"message": str(self), "code": "PAPER_UNAVAILABLE", "field": "paper_id"}


class ExamNotReadyError(Exception):
    """Kỳ thi chưa đủ điều kiện phát hành. `problems` liệt kê từng điều còn thiếu để cô sửa một lượt."""

    def __init__(self, problems: list[str], missing_questions: list[str] | None = None) -> None:
        super().__init__("Kỳ thi chưa đủ điều kiện phát hành: " + "; ".join(problems))
        self.problems = problems
        self.missing_questions = missing_questions or []

    @property
    def detail(self) -> dict:
        return {"message": str(self), "problems": self.problems, "missing_questions": self.missing_questions}
