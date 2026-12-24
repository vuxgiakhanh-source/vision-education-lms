"""Một chỗ duy nhất đổi lỗi nghiệp vụ Phòng thi ảo (domain/errors.py) sang mã HTTP.

Service ném lỗi miền hoặc lỗi chuyển đổi thuần Python. Router của học sinh và giáo viên dùng chung route class này,
nên cùng một lỗi trả cùng mã và dạng `detail` ({"code", "message", ...}). `ExamDomainError` đứng cuối để lỗi miền
chưa khai báo vẫn ra 409.
"""

from fastapi import status

from app.core.http_errors import mapped_error_route
from app.modules.exams.domain.exceptions import (
    AnswerKeyIncomplete,
    AttemptClosed,
    EpochMismatch,
    ExamDomainError,
    ExamExtensionBusy,
    ExamNotFound,
    InvalidAnswers,
    InvalidTeacherAction,
    NotAllowedToEnter,
    RequestIdReused,
    VersionConflict,
)
from app.modules.exams.source_files.exceptions import (
    OfficeConverterBusy,
    OfficeConverterTimeout,
)

ExamDomainRoute = mapped_error_route({
    OfficeConverterBusy: status.HTTP_503_SERVICE_UNAVAILABLE,
    OfficeConverterTimeout: status.HTTP_503_SERVICE_UNAVAILABLE,
    ExamExtensionBusy: status.HTTP_503_SERVICE_UNAVAILABLE,
    ExamNotFound: status.HTTP_404_NOT_FOUND,
    NotAllowedToEnter: status.HTTP_403_FORBIDDEN,
    AttemptClosed: status.HTTP_410_GONE,
    EpochMismatch: status.HTTP_409_CONFLICT,
    VersionConflict: status.HTTP_409_CONFLICT,
    RequestIdReused: status.HTTP_409_CONFLICT,
    InvalidTeacherAction: status.HTTP_409_CONFLICT,
    InvalidAnswers: status.HTTP_422_UNPROCESSABLE_CONTENT,
    AnswerKeyIncomplete: status.HTTP_422_UNPROCESSABLE_CONTENT,
    ExamDomainError: status.HTTP_409_CONFLICT,
})
