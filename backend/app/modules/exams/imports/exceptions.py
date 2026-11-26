class SourceFileNotFoundError(Exception):
    """Tệp đề (hoặc ảnh trong tệp Word) không tồn tại hay không thuộc giáo viên đang hỏi."""


class SourceFileUnavailableError(Exception):
    """Bộ đọc đang bận hoặc đọc quá lâu; thử lại sau."""


class SourceFileReadError(Exception):
    """Đọc được tệp nhưng không trích được nội dung."""
