class PaperNotFoundError(Exception):
    """Đề (hoặc tệp nguồn của đề) không tồn tại hay không thuộc giáo viên đang thao tác."""


class PaperLockedError(Exception):
    """Đề đã khóa vì đã gắn với kỳ thi phát hành: không sửa đáp án được nữa."""


class PaperConflictError(Exception):
    """Đề đã được sửa ở nơi khác (sai version), hoặc khóa gửi lại đã dùng cho một đề khác."""


class InvalidPaperError(Exception):
    """Đáp án không khớp với câu hỏi (phương án không có trên đề, thiếu ý, mã câu lạ...)."""
