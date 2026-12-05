"""Lỗi thuần Python khi lưu, đọc và chuyển đổi tệp đề. Router của giáo viên và học sinh đổi sang mã HTTP."""


class SourceFileNotFoundError(Exception):
    """Tệp đề (hoặc ảnh trong tệp Word) không tồn tại hay không thuộc giáo viên đang hỏi."""


class SourceFileUnavailableError(Exception):
    """Bộ đọc đang bận hoặc đọc quá lâu; thử lại sau."""


class SourceFileReadError(Exception):
    """Đọc được tệp nhưng không trích được nội dung."""


class OfficeConverterError(Exception):
    """Lỗi chung của bộ chuyển đổi. `detail` là nội dung phản hồi cho giao diện."""

    code = "preview_failed"
    default_message = "Không tạo được bản xem trước của tệp Word."

    def __init__(self, message: str = "") -> None:
        super().__init__(message or self.default_message)

    @property
    def detail(self) -> dict:
        return {"code": self.code, "message": str(self)}


class OfficeConverterUnavailable(OfficeConverterError):
    code = "preview_unavailable"
    default_message = "Máy chủ chưa cài bộ chuyển đổi Word (LibreOffice)."


class OfficeConverterBusy(OfficeConverterError):
    code = "preview_busy"
    default_message = "Bộ chuyển đổi Word đang bận. Hãy thử lại sau ít phút."


class OfficeConverterTimeout(OfficeConverterError):
    code = "preview_timeout"
    default_message = "Chuyển tệp Word quá lâu. Hãy thử lại."


class OfficeConversionFailed(OfficeConverterError):
    code = "preview_failed"
    default_message = "Không chuyển được tệp Word."


class OfficeOutputInvalid(OfficeConversionFailed):
    code = "preview_invalid"
    default_message = "Bộ chuyển đổi trả về kết quả không hợp lệ."
