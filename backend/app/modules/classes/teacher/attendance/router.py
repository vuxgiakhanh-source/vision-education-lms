from collections.abc import AsyncIterator
from typing import Annotated
from urllib.parse import quote

from fastapi import APIRouter, Depends, Path, Query, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, sessionmaker

from app.core.dependencies import (
    LoginIdentity,
    assigned_assistant,
    get_login_identity,
    require_teacher_access,
)
from app.core.http_errors import mapped_error_route
from app.core.realtime import event_stream, shared_tick
from app.database.database import DbSession, get_session_factory
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)

from .exceptions import (
    AttendanceClassNotFoundError,
    AttendanceBusyError,
    AttendanceConflictError,
    AttendanceSessionNotFoundError,
    AttendanceStudentNotFoundError,
)
from .export import build_month_workbook
from .repository import TeacherAttendanceRepository
from .schemas import (
    AttendanceAdditionCandidate,
    AttendanceAdditionRequest,
    AttendanceClass,
    AttendanceClassTotals,
    AttendanceNoteRequest,
    AttendanceStatusRequest,
    AttendanceTransferOptions,
    AttendanceTransferRequest,
    ClassAttendanceSchedule,
    SessionAttendanceResponse,
    StudentAttendanceHistory,
)
from .service import TeacherAttendanceService

stream_join_interval = 0.05
stream_check_interval = 0.75
# Cùng giới hạn với ô chọn tháng ở giao diện (2000-01 đến 2099-12).
MONTH_PATTERN = r"^20\d{2}-(0[1-9]|1[0-2])$"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
stream_checks = 40


teacher_attendance_router = APIRouter(
    prefix="/teacher",
    dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({
        AttendanceSessionNotFoundError: status.HTTP_404_NOT_FOUND,
        AttendanceClassNotFoundError: status.HTTP_404_NOT_FOUND,
        AttendanceStudentNotFoundError: status.HTTP_404_NOT_FOUND,
        AttendanceConflictError: status.HTTP_409_CONFLICT,
        AttendanceBusyError: status.HTTP_503_SERVICE_UNAVAILABLE,
    }),
)


def get_teacher_attendance_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)] = None) -> TeacherAttendanceService:
    return TeacherAttendanceService(TeacherAttendanceRepository(db, assistant), TemporaryTransferRepository(db))


@teacher_attendance_router.get("/students/{student_id}/attendance")
def get_student_attendance_history(
    response: Response,
    student_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> StudentAttendanceHistory:
    response.headers["Cache-Control"] = "no-store"
    return service.get_student_history(student_id)


@teacher_attendance_router.get("/classes/attendance")
def get_attendance_classes(
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> list[AttendanceClass]:
    return service.get_classes()


@teacher_attendance_router.get("/classes/attendance/monthly-totals")
def get_monthly_attendance_totals(
    month: Annotated[str, Query(pattern=r"^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$")],
    response: Response,
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> list[AttendanceClassTotals]:
    response.headers["Cache-Control"] = "no-store"
    return service.get_month_totals(int(month[:4]), int(month[5:]))


@teacher_attendance_router.get("/classes/attendance/weekly-totals")
def get_weekly_attendance_totals(
    response: Response,
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> list[AttendanceClassTotals]:
    response.headers["Cache-Control"] = "no-store"
    return service.get_weekly_totals()


@teacher_attendance_router.get("/classes/{class_id}/attendance/sessions")
def get_class_attendance_schedule(
    class_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> ClassAttendanceSchedule:
    return service.get_class_schedule(class_id)


@teacher_attendance_router.get("/classes/{class_id}/attendance/export")
def export_month(
    class_id: Annotated[int, Path(gt=0)],
    month: Annotated[str, Query(pattern=MONTH_PATTERN, description="Tháng dạng YYYY-MM, năm 2000–2099")],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> Response:
    year, month_number = (int(part) for part in month.split("-"))
    report = service.month_report(class_id, year, month_number)
    filename = f"diem-danh-lop-{class_id}-{month}.xlsx"
    readable = f"Điểm danh {report.class_name} {month}.xlsx"
    return Response(build_month_workbook(report), media_type=XLSX, headers={
        "Content-Disposition": f"attachment; filename=\"{filename}\"; filename*=UTF-8''{quote(readable)}",
        "Cache-Control": "no-store",
    })


@teacher_attendance_router.get("/sessions/{session_id}/attendance")
def get_attendance(
    session_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> SessionAttendanceResponse:
    return service.get_attendance(session_id)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/note", status_code=204)
def save_attendance_note(
    session_id: Annotated[int, Path(gt=0)],
    request: AttendanceNoteRequest,
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.save_note(session_id, request.note)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/{student_id}/note", status_code=204)
def save_attendance_student_note(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    request: AttendanceNoteRequest,
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.save_student_note(session_id, student_id, request.note)


@teacher_attendance_router.get("/sessions/{session_id}/attendance/stream")
async def stream_attendance(
    identity: Annotated[LoginIdentity, Depends(get_login_identity)],
    session_id: Annotated[int, Path(gt=0)],
    session_factory: Annotated[sessionmaker[Session], Depends(get_session_factory)],
) -> StreamingResponse:
    def snapshot() -> str:
        # Each read gets a fresh transaction, even when the last write used another worker.
        with session_factory() as db:
            viewer = (identity.user_id, identity.access_version)
            return get_teacher_attendance_service(db, assigned_assistant(identity)).get_attendance(session_id, viewer=viewer).model_dump_json()

    # Keep the first read separate so a newly opened tab cannot join a poll
    # started before its latest edit. Identical tabs then follow the same ticks.
    key = ("attendance", session_factory, identity.user_id, identity.access_version, session_id)
    first = await shared_tick((key, "initial"), snapshot, stream_join_interval)

    async def snapshots() -> AsyncIterator[str]:
        previous = first
        yield f"data: {first}\n\n"
        for step in range(1, stream_checks + 1):
            try:
                current = await shared_tick(key, snapshot, stream_check_interval,
                                            topic=("attendance", session_factory, session_id))
            except AttendanceSessionNotFoundError:
                return
            if current != previous:
                yield f"data: {current}\n\n"
                previous = current
            elif step % 12 == 0:
                yield ": keep-alive\n\n"

    return event_stream(snapshots())


@teacher_attendance_router.get("/sessions/{session_id}/attendance/addition-candidates")
def get_attendance_addition_candidates(
    session_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> list[AttendanceAdditionCandidate]:
    return service.get_addition_candidates(session_id)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/{student_id}/addition", status_code=204)
def add_attendance_student(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    request: AttendanceAdditionRequest,
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.add_student(session_id, student_id, request)


@teacher_attendance_router.delete("/sessions/{session_id}/attendance/{student_id}/addition/{removal_id}", status_code=204)
def remove_added_attendance_student(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    removal_id: Annotated[str, Path(pattern=r"^[0-9a-f]{32}$")],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.remove_added_student(session_id, student_id, removal_id)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/{student_id}/present", status_code=204)
def mark_present(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.mark_present(session_id, student_id)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/{student_id}/status", status_code=204)
def set_attendance_status(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    request: AttendanceStatusRequest,
    http: Request,
    identity: Annotated[LoginIdentity, Depends(get_login_identity)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    recorded = service.set_status(
        session_id, student_id, request.status,
        actor=(identity.user_id, identity.role.value, http.client.host if http.client else None),
    )
    if recorded:
        http.state.attendance_audited = True


@teacher_attendance_router.delete("/sessions/{session_id}/attendance/{student_id}/present", status_code=204)
def unmark_present(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.unmark_present(session_id, student_id)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/close", status_code=204)
def close_attendance(
    session_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.close_attendance(session_id)


@teacher_attendance_router.get("/sessions/{session_id}/attendance/{student_id}/transfer-options")
def get_transfer_options(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
    allow_present_correction: bool = False,
    allow_ended_sessions: bool = False,
    original_session_id: Annotated[int | None, Query(gt=0)] = None,
) -> AttendanceTransferOptions:
    return service.get_transfer_options(session_id, student_id,
                                        allow_present_correction=allow_present_correction, allow_ended_sessions=allow_ended_sessions,
                                        original_session_id=original_session_id)


@teacher_attendance_router.put("/sessions/{session_id}/attendance/{student_id}/transfer", status_code=204)
def transfer_student(
    session_id: Annotated[int, Path(gt=0)],
    student_id: Annotated[int, Path(gt=0)],
    request: AttendanceTransferRequest,
    service: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)],
) -> None:
    service.transfer_student(session_id, student_id, request)
