class PaperNotFoundError(Exception):
    """Đề (hoặc tệp nguồn của đề) không tồn tại hay không thuộc giáo viên đang thao tác."""


class PaperLockedError(Exception):
    """Đề đã khóa vì đã gắn với kỳ thi phát hành: không sửa đáp án được nữa."""


class PaperConflictError(Exception):
    """Đề đã được sửa ở nơi khác (sai version), hoặc khóa gửi lại đã dùng cho một đề khác."""


class InvalidPaperError(Exception):
    """Đáp án không khớp với câu hỏi (phương án không có trên đề, thiếu ý, mã câu lạ...)."""


class ScoringLockedError(Exception):
    """Đã có kỳ thi dùng đề mở phòng hoặc có bài làm: không đổi thang điểm được nữa."""


class InvalidScoringError(Exception):
    """Thang điểm không hợp lệ. `problems` liệt kê từng lỗi để cô sửa một lượt."""

    def __init__(self, problems: list[str]) -> None:
        super().__init__("Thang điểm chưa hợp lệ: " + "; ".join(problems))
        self.problems = problems

    @property
    def detail(self) -> dict:
        return {"message": str(self), "problems": self.problems}
