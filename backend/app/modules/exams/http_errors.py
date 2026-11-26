"""Một chỗ duy nhất đổi lỗi nghiệp vụ Phòng thi ảo (domain/errors.py) sang mã HTTP.

Service chỉ ném lỗi miền thuần Python; router của học sinh và giáo viên dùng chung route class này, nên cùng một
lỗi luôn ra cùng một mã và cùng dạng `detail` ({"code", "message", ...}) để giao diện xử lý theo `code`.
"""

from fastapi import HTTPException, Request, status
from fastapi.routing import APIRoute

from app.modules.exams.domain.errors import (
    AnswerKeyIncomplete,
    AttemptClosed,
    EpochMismatch,
    ExamDomainError,
    ExamNotFound,
    InvalidAnswers,
    InvalidTeacherAction,
    NotAllowedToEnter,
    RequestIdReused,
    VersionConflict,
)

_STATUS: list[tuple[type[ExamDomainError], int]] = [
    (ExamNotFound, status.HTTP_404_NOT_FOUND),
    (NotAllowedToEnter, status.HTTP_403_FORBIDDEN),
    (AttemptClosed, status.HTTP_410_GONE),
    (EpochMismatch, status.HTTP_409_CONFLICT),
    (VersionConflict, status.HTTP_409_CONFLICT),
    (RequestIdReused, status.HTTP_409_CONFLICT),
    (InvalidTeacherAction, status.HTTP_409_CONFLICT),
    (InvalidAnswers, status.HTTP_422_UNPROCESSABLE_CONTENT),
    (AnswerKeyIncomplete, status.HTTP_422_UNPROCESSABLE_CONTENT),
]


def to_http(error: ExamDomainError) -> HTTPException:
    detail: dict = {"code": error.code, "message": str(error)}
    if isinstance(error, AttemptClosed):
        detail["receipt_code"] = error.receipt_code
    if isinstance(error, VersionConflict):
        detail["server_answers"] = error.server_answers
        detail["server_version"] = error.server_version
    if isinstance(error, AnswerKeyIncomplete):
        detail["missing"] = error.missing
    code = next((c for kind, c in _STATUS if isinstance(error, kind)), status.HTTP_409_CONFLICT)
    return HTTPException(code, detail)


class ExamDomainRoute(APIRoute):
    def get_route_handler(self):
        handle = super().get_route_handler()

        async def handle_domain_errors(request: Request):
            try:
                return await handle(request)
            except ExamDomainError as error:
                raise to_http(error) from error

        return handle_domain_errors
