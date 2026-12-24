"""API phòng thi của học sinh.

- Vào phòng (start) dùng token đăng nhập. Mọi thao tác sau đó dùng token lượt thi do start cấp: token gắn với đúng
  một lượt và hết hạn theo hạn nộp, nên em F5 hay mạng chập chờn không phải đăng nhập lại giữa giờ.
- Lỗi nghiệp vụ được đổi sang mã HTTP ở một chỗ dùng chung (exams/http_errors.py), kèm `code` ổn định.
"""

import asyncio
from base64 import b64encode
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Request
from fastapi.responses import Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.concurrency import run_in_threadpool

from app.core.clock import center_local_now
from app.core.config import settings
from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.logger import logger
from app.core.realtime import event_stream, grouped_write, read_for_user, shared_tick
from app.core.responses import private_json
from app.core.work_metrics import run_group
from app.database.database import DbSession, get_session_factory
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from app.modules.exams.attempts.token import (
    AttemptClaims,
    renewed_token,
    verify_attempt_token,
)
from app.modules.exams.domain.exceptions import ExamNotFound, NotAllowedToEnter
from app.modules.exams.http_errors import ExamDomainRoute
from app.modules.exams.source_files.responses import (
    accepts_zstd,
    compressed_pdf,
    image_response,
    pdf_response,
)

from .lobby_pdf import paper_key
from .repository import StudentRoomRepository
from .schemas import (
    AttemptControl,
    AttemptState,
    AttemptTiming,
    EventsRequest,
    EventsResponse,
    Receipt,
    SaveRequest,
    SaveResponse,
    StartRequest,
    StartResponse,
    StudentExamItem,
    StudentExamReview,
    StudentExamScore,
    StudentExamStatistics,
    StudentExamTopicBreakdown,
    SubmitRequest,
    TakeOverRequest,
)
from .service import StudentRoomService

student_room_router = APIRouter(prefix="/student/exams", route_class=ExamDomainRoute)
_attempt_bearer = HTTPBearer()
# One fallback read per room per second. Keep stream rotation and heartbeats
# within the existing browser timeouts. Forced submissions also wake waiting readers.
TIMING_TICKS = 72


def get_room_service(db: DbSession) -> StudentRoomService:
    return StudentRoomService(StudentRoomRepository(db), AttemptService(AttemptRepository(db)), settings.exam_source_storage_root)


async def attempt_claims(
    request: Request,
    attempt_id: Annotated[int, Path(gt=0)],
    credentials: Annotated[HTTPAuthorizationCredentials, Depends(_attempt_bearer)],
) -> AttemptClaims:
    claims = verify_attempt_token(credentials.credentials)
    if claims.attempt_id != attempt_id:
        raise NotAllowedToEnter("Token không thuộc lượt thi này.")
    request.state.audit_id = claims.student_id
    request.state.login_role = "student"
    return claims


def _read_exams(factory, student_ids):
    with factory() as db:
        return get_room_service(db).list_exams(student_ids)


@student_room_router.get("", response_model=list[StudentExamItem])
async def list_my_exams(
    request: Request,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> Response:
    student_id = require_student_access(identity)
    exams = await read_for_user(factory, _read_exams, student_id)
    response = private_json(request, exams, compress_from=1024)
    response.headers["Cache-Control"] = "private, no-store"
    return response


def _read_scores(factory, student_ids):
    with factory() as db:
        return get_room_service(db).list_scores(student_ids)


def _read_statistics(factory, student_ids):
    with factory() as db:
        return get_room_service(db).statistics(student_ids)


@student_room_router.get("/statistics", response_model=StudentExamStatistics)
async def read_statistics(
    request: Request,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> Response:
    data = await read_for_user(factory, _read_statistics, require_student_access(identity))
    response = private_json(request, data, compress_from=1024)
    response.headers["Cache-Control"] = "private, no-store"
    return response


@student_room_router.get("/scores")
async def list_my_exam_scores(
    response: Response,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> list[StudentExamScore]:
    student_id = require_student_access(identity)
    response.headers["Cache-Control"] = "private, no-store"
    return await read_for_user(factory, _read_scores, student_id)


@student_room_router.get("/topic-breakdown")
async def topic_breakdown(
    response: Response,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> list[StudentExamTopicBreakdown]:
    response.headers["Cache-Control"] = "private, no-store"
    return await read_for_user(factory, _read_topic_breakdowns, require_student_access(identity))


def _read_topic_breakdowns(factory, student_ids):
    with factory() as db:
        return get_room_service(db).topic_breakdown(student_ids)


@student_room_router.get("/{exam_id}/review")
def review_exam(
    exam_id: Annotated[int, Path(gt=0)], response: Response,
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
    include_answers: bool = True,
    attempt_id: Annotated[int | None, Query(gt=0)] = None,
) -> StudentExamReview:
    response.headers["Cache-Control"] = "private, no-store"
    return service.review(exam_id, student_id, attempt_id=attempt_id, include_answers=include_answers)


def _pdf_files(factory, pairs, exam_id):
    with factory() as db:
        return get_room_service(db).pdf_files(pairs, exam_id)


def _pdf_responses(factory, pairs, exam_id, use_zstd):
    files = _pdf_files(factory, pairs, exam_id)
    # X-Accel-Redirect headers are identical for the same authorized file in this batch.
    # Each caller needs its own response, particularly for streaming without nginx.
    headers = {}
    encoded = {}
    for pair, path in files.items():
        if isinstance(path, str):
            continue
        # Work on authorized paths only, after the DB session closes. Bound work per batch.
        if use_zstd:
            if path not in encoded and len(encoded) < 2:
                encoded[path] = compressed_pdf(path)
            if payload := encoded.get(path):
                files[pair] = Response(payload, media_type="application/pdf", headers={
                    "Cache-Control": "private, no-store", "Vary": "Accept-Encoding", "Content-Encoding": "zstd",
                })
                continue
        if settings.exam_file_accel_prefix:
            if path not in headers:
                headers[path] = dict(pdf_response(path).headers)
            files[pair] = Response(headers=headers[path])
        else:
            files[pair] = pdf_response(path)
        files[pair].headers["Vary"] = "Accept-Encoding"
    return files


async def _send_pdf(request, factory, student_id, attempt_id, exam_id=None):
    response = await read_for_user(factory, _pdf_responses, (student_id, attempt_id), exam_id, accepts_zstd(request))
    if response is None:
        raise ExamNotFound("Không tìm thấy bài đã nộp của bạn." if exam_id else "Kỳ thi không có tệp đề.")
    if isinstance(response, str):
        raise ExamNotFound(response)
    return response


@student_room_router.get("/{exam_id}/review/paper-file")
async def get_review_paper_file(
    request: Request,
    exam_id: Annotated[int, Path(gt=0)], identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
    attempt_id: Annotated[int | None, Query(gt=0)] = None,
) -> Response:
    return await _send_pdf(request, factory, require_student_access(identity), attempt_id or 0, exam_id)


@student_room_router.get("/{exam_id}/review/paper-image")
def get_review_paper_image(
    exam_id: Annotated[int, Path(gt=0)], reference: Annotated[str, Query(min_length=1, max_length=255)],
    student_id: Annotated[int, Depends(require_student_access)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
    attempt_id: Annotated[int | None, Query(gt=0)] = None,
) -> Response:
    return image_response(*service.paper_image(service.review_source_claims(exam_id, student_id, attempt_id), reference))


LOBBY_TICKS = 200


def _lobby_pdfs(factory, identities, exam_id):
    with factory() as db:
        return get_room_service(db).lobby_pdf(exam_id, identities)


def _release_keys(factory, pairs, exam_id):
    with factory() as db:
        digests = get_room_service(db).pdf_files(pairs, None, digest_only=True, release_exam_id=exam_id)
    return {pair: b64encode(paper_key(exam_id, digest)).decode("ascii") for pair, digest in digests.items()}


@student_room_router.get("/{exam_id}/lobby/pdf")
async def preload_lobby_pdf(
    exam_id: Annotated[int, Path(gt=0)], identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
):
    student_id = require_student_access(identity)
    data = await read_for_user(
        factory, _lobby_pdfs, (student_id, identity.access_version, identity.role), exam_id,
    )
    return Response(data, status_code=200 if data else 204, media_type="application/octet-stream",
                    headers={"Cache-Control": "private, no-store"})


@student_room_router.get("/{exam_id}/lobby")
async def exam_lobby(
    exam_id: Annotated[int, Path(gt=0)], response: Response,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    stream: bool = False, factory=Depends(get_session_factory),
):
    student_id = require_student_access(identity)

    def read():
        with factory() as db:
            return StudentRoomRepository(db).lobby(exam_id)

    async def snapshot(delay):
        rows = await shared_tick(("lobby", factory, exam_id, delay), read, delay)
        row = rows.get(student_id)
        if (row is None or not row.is_active or row.must_change_password or row.role != identity.role
                or row.access_version != identity.access_version):
            return None
        return StudentRoomService.lobby_state(row, center_local_now())

    initial = await snapshot(0.025)
    if initial is None:
        raise NotAllowedToEnter("Không có quyền vào phòng chờ.")
    if not stream:
        response.headers["Cache-Control"] = "private, no-store"
        return initial

    async def events():
        previous = None
        for tick in range(LOBBY_TICKS):
            current = initial if tick == 0 else await snapshot(0.3)
            if current is None:
                yield 'data: {"state":"unavailable"}\n\n'
                return
            version = (current.state, current.opens_at, current.closes_at, current.duration_minutes)
            if version != previous or tick % 25 == 0:
                yield f"data: {current.model_dump_json()}\n\n"
                previous = version
            if current.state in ("cancelled", "closed"):
                return

    return event_stream(events())


_entrants = {}


async def _first_entry(factory, exam_id, student_id, device_id):
    key = asyncio.get_running_loop(), factory, exam_id
    group = _entrants.get(key)
    if group is None:
        devices = {}

        def start():
            with factory() as db:
                return get_room_service(db).start_first_group(exam_id, devices)

        async def collect():
            try:
                await asyncio.sleep(0.04)
            finally:
                if _entrants.get(key) is group:
                    del _entrants[key]
            if len(devices) == 1:
                return {}
            return await run_group(len(devices), start)

        task = asyncio.create_task(collect())
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        group = _entrants[key] = devices, task
    devices, task = group
    owner = devices.setdefault(student_id, device_id)
    if len(devices) >= 300:
        del _entrants[key]
    results = await asyncio.shield(task)
    return results.get(student_id) if owner == device_id else None


@student_room_router.post("/{exam_id}/start")
async def start_exam(
    exam_id: Annotated[int, Path(gt=0)],
    request: StartRequest,
    response: Response,
    identity: Annotated[LoginIdentity, Depends(live_identity)],
    factory=Depends(get_session_factory),
) -> StartResponse:
    student_id = require_student_access(identity)
    result = await _first_entry(factory, exam_id, student_id, request.device_id)

    def resume():
        with factory() as db:
            return get_room_service(db).start(exam_id, student_id, request.device_id)

    if result is None:
        result = await run_in_threadpool(resume)
    response.headers["Cache-Control"] = "private, no-store"
    if request.has_lobby_pdf and result.status == "in_progress" and not result.takeover_required:
        # Recheck access after start commits. Never mutate a shared first-entry result.
        key = await read_for_user(factory, _release_keys, (student_id, result.attempt_id), exam_id)
        if key:
            return result.model_copy(update={"lobby_pdf_key": key})
    return result


@student_room_router.post("/attempts/{attempt_id}/take-over")
def take_over(
    request: TakeOverRequest,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> AttemptState:
    return service.take_over(claims, request.device_id)


@student_room_router.get("/attempts/{attempt_id}/timing")
def get_attempt_timing(
    response: Response,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
    include_control: bool = False,
) -> AttemptTiming | AttemptControl:
    response.headers["Cache-Control"] = "private, no-store"
    if include_control:
        return service.room_timing(claims)[1]
    return service.timing(claims)


def _initial_timings(factory, pairs):
    with factory() as db:
        return StudentRoomRepository(db).initial_timings(pairs)


@student_room_router.get("/attempts/{attempt_id}/timing/stream")
async def stream_attempt_timing(
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    factory=Depends(get_session_factory),
):
    row = await read_for_user(factory, _initial_timings, (claims.attempt_id, claims.student_id))
    if row is None:
        raise NotAllowedToEnter("Lượt thi không còn mở.")
    exam_id = row.exam_id
    initial = StudentRoomService.control(row) or AttemptTiming(
        deadline_at=row.deadline_at, server_now=center_local_now(),
        attempt_token=renewed_token(claims, row.deadline_at), write_epoch=row.write_epoch,
    )

    def read():
        with factory() as db:
            return StudentRoomRepository(db).room_timings(exam_id)

    async def events():
        yield f"data: {initial.model_dump_json()}\n\n"
        if isinstance(initial, AttemptControl):
            return
        previous = initial.deadline_at, initial.write_epoch
        topic = ("exam-timing", factory, exam_id)
        ticks = TIMING_TICKS - claims.attempt_id % max(1, TIMING_TICKS // 8)
        for tick in range(1, ticks + 1):
            rows = await shared_tick(topic, read, 1.0, topic=topic)
            if claims.expires_at and datetime.now(timezone.utc) >= claims.expires_at:
                return
            row = rows.get((claims.attempt_id, claims.student_id))
            if row is None:
                return
            control = StudentRoomService.control(row)
            if control:
                yield f"data: {control.model_dump_json()}\n\n"
                return
            deadline = row.deadline_at
            if (deadline, row.write_epoch) != previous:
                previous = deadline, row.write_epoch
                timing = AttemptTiming(deadline_at=deadline, server_now=center_local_now(),
                                       attempt_token=renewed_token(claims, deadline), write_epoch=row.write_epoch)
                yield f"data: {timing.model_dump_json()}\n\n"
            elif tick % 7 == 0:
                yield ": keepalive\n\n"

    return event_stream(events())


@student_room_router.put("/attempts/{attempt_id}/answers")
def save_answers(
    request: SaveRequest,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    factory=Depends(get_session_factory),
) -> SaveResponse:
    # Release the connection in this worker even on version conflicts and retries.
    with factory() as db:
        return get_room_service(db).save(claims, request)


def _submissions(factory, items):
    if len(items) > 1:
        with factory() as db:
            try:
                batch = get_room_service(db).attempts.submit_group(items)
            except Exception as exc:
                logger.warning("Retrying {} submissions separately after {}", len(items), type(exc).__name__)
                # Only retry before commit. A commit error can have an unknown outcome.
                db.rollback()
            else:
                if batch is not None:
                    receipts = [StudentRoomService.receipt(result) for result in batch]
                    db.commit()
                    return receipts
    results = []
    for claims, request, received in items:
        try:
            with factory() as db:
                service = get_room_service(db)
                service.attempts.now_fn = lambda at=received: at
                results.append(service.submit(claims, request))
        except Exception as exc:
            results.append(exc)
    return results


@student_room_router.post("/attempts/{attempt_id}/submit")
async def submit_attempt(
    request: SubmitRequest,
    http_request: Request,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    factory=Depends(get_session_factory),
) -> Receipt:
    result = await grouped_write(factory, _submissions, (claims, request, center_local_now()))
    http_request.state.login_id = claims.student_id
    return result


@student_room_router.post("/attempts/events")
def record_events(
    request: EventsRequest,
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> EventsResponse:
    return EventsResponse(recorded=service.record_events(request))


@student_room_router.get("/attempts/{attempt_id}/paper-file")
async def get_paper_file(
    request: Request,
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    factory=Depends(get_session_factory),
) -> Response:
    return await _send_pdf(request, factory, claims.student_id, claims.attempt_id)


@student_room_router.get("/attempts/{attempt_id}/paper-image")
def get_paper_image(
    reference: Annotated[str, Query(min_length=1, max_length=255)],
    claims: Annotated[AttemptClaims, Depends(attempt_claims)],
    service: Annotated[StudentRoomService, Depends(get_room_service)],
) -> Response:
    return image_response(*service.paper_image(claims, reference))
