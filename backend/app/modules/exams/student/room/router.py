"""API phòng thi của học sinh.

- Vào phòng (start) dùng token đăng nhập. Mọi thao tác sau đó dùng token lượt thi do start cấp: token gắn với đúng
  một lượt và hết hạn theo hạn nộp, nên em F5 hay mạng chập chờn không phải đăng nhập lại giữa giờ.
- Lỗi nghiệp vụ được đổi sang mã HTTP ở một chỗ dùng chung (exams/http_errors.py), kèm `code` ổn định.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import FileResponse, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.dependencies import require_student_access
from app.database.database import DbSession
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from app.modules.exams.attempts.token import AttemptClaims, verify_attempt_token
from app.modules.exams.domain.errors import NotAllowedToEnter
from app.modules.exams.http_errors import ExamDomainRoute

from .repository import StudentRoomRepository
from .schemas import (
    AttemptState,
    EventsRequest,
    EventsResponse,
    Receipt,
    SaveRequest,
    SaveResponse,
    StartRequest,
    StartResponse,
    StudentExamItem,
    SubmitRequest,
    TakeOverRequest,
)
from .service import StudentRoomService

student_room_router = APIRouter(prefix="/student/exams", route_class=ExamDomainRoute)
_attempt_bearer = HTTPBearer()


def get_room_service(db: DbSession) -> StudentRoomService:
    return StudentRoomService(StudentRoomRepository(db), AttemptService(AttemptRepository(db)), settings.exam_source_storage_root)


def attempt_claims(
    attempt_id: Annotated[int, Path(gt=0)],
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_attempt_bearer)],
) -> AttemptClaims:
    claims = verify_attempt_token(credentials.credentials)
    if claims.attempt_id != attempt_id:
        raise NotAllowedToEnter("Token không thuộc lượt thi này.")
    return claims


@student_room_router.get("")
def list_my_exams(
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> list[StudentExamItem]:
    return service.list_exams(student_id)


@student_room_router.post("/{exam_id}/start")
def start_exam(
    exam_id: Annotated[int, Path(gt=0)],
    request: StartRequest,
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> StartResponse:
    return service.start(exam_id, student_id, request.device_id)


@student_room_router.post("/attempts/{attempt_id}/take-over")
def take_over(
    request: TakeOverRequest,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> AttemptState:
    return service.take_over(claims, request.device_id)


@student_room_router.put("/attempts/{attempt_id}/answers")
def save_answers(
    request: SaveRequest,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> SaveResponse:
    return service.save(claims, request)


@student_room_router.post("/attempts/{attempt_id}/submit")
def submit_attempt(
    request: SubmitRequest,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> Receipt:
    return service.submit(claims, request)


@student_room_router.post("/attempts/events")
def record_events(
    request: EventsRequest,
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> EventsResponse:
    return EventsResponse(recorded=service.record_events(request))


@student_room_router.get("/attempts/{attempt_id}/paper-file")
def get_paper_file(
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> Response:
    path = service.paper_file(claims)
    headers = {"Cache-Control": "private, no-store"}
    if settings.exam_file_accel_prefix:
        # Sau Nginx: chỉ trả đường dẫn nội bộ <chủ đề>/<tệp>, Nginx tự gửi tệp từ cùng thư mục lưu đề
        # (deploy/nginx/lms.conf, mục /protected-exams/). Tiến trình Python không giữ kết nối trong lúc truyền.
        accel = f"{settings.exam_file_accel_prefix}{path.parent.name}/{path.name}"
        return Response(media_type="application/pdf", headers={**headers, "X-Accel-Redirect": accel})
    return FileResponse(path, media_type="application/pdf", headers=headers)


@student_room_router.get("/attempts/{attempt_id}/paper-image")
def get_paper_image(
    reference: Annotated[str, Query(min_length=1, max_length=255)],
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> Response:
    data, media_type = service.paper_image(claims, reference)
    return Response(data, media_type=media_type, headers={
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })
