class DraftNotFoundError(Exception):
    pass


class DraftGoneError(Exception):
    pass


class DraftConflictError(Exception):
    pass


class InvalidDraftAudienceError(Exception):
    pass


class ExamNotReadyError(Exception):
    """Kỳ thi chưa đủ điều kiện phát hành. `problems` liệt kê từng điều còn thiếu để cô sửa một lượt."""

    def __init__(self, problems: list[str], missing_questions: list[str] | None = None) -> None:
        super().__init__("Kỳ thi chưa đủ điều kiện phát hành: " + "; ".join(problems))
        self.problems = problems
        self.missing_questions = missing_questions or []
