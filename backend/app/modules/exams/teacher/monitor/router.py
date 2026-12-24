"""API giáo viên theo dõi, điều khiển và đối soát kỳ thi đã phát hành.

Mọi thao tác kiểm giáo viên sở hữu kỳ thi (ExamNotFound -> 404) và lượt thi thuộc đúng kỳ thi trên đường dẫn.
Router phải được đăng ký TRƯỚC router kỳ thi nháp: GET /teacher/exams/published sẽ bị route
GET /teacher/exams/{exam_id} của nháp bắt trước nếu đứng sau.
"""

import asyncio
import csv
import io
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.core.clock import center_local_now, to_center_iso
from app.core.dependencies import (
    LoginIdentity,
    assigned_assistant,
    live_identity,
    require_teacher_access,
)
from app.core.enums.user_role import UserRole
from app.core.realtime import notify_change
from app.database.database import DbSession, get_session_factory
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from app.modules.exams.domain.exceptions import AttemptClosed
from app.modules.exams.http_errors import ExamDomainRoute

from ..control.service import TeacherControlService
from .repository import MonitorRepository
from .schemas import (
    ActionResult,
    AddableStudent,
    AddExamStudentRequest,
    AddExamStudentResult,
    ExamInfoChange,
    ExamResultExportRow,
    ExamResultReview,
    ExamResultRow,
    ExtraAttemptRequest,
    HomeworkDeadlineChange,
    LateDecisionRequest,
    LateSubmissionItem,
    MinutesAndReason,
    MonitorResponse,
    ReasonOnly,
    ResultsVisibilityRequest,
    ScheduleChange,
    StudentRow,
    TeacherExamItem,
)
from .service import MonitorService

exam_monitor_router = APIRouter(prefix="/teacher/exams", route_class=ExamDomainRoute)

TeacherId = Annotated[int, Depends(require_teacher_access)]
ExamId = Annotated[int, Path(gt=0)]


def get_monitor_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> MonitorService:
    return MonitorService(MonitorRepository(db, assistant))


def get_control_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> TeacherControlService:
    return TeacherControlService(AttemptService(AttemptRepository(db)), MonitorRepository(db, assistant))


Monitor = Annotated[MonitorService, Depends(get_monitor_service)]
Control = Annotated[TeacherControlService, Depends(get_control_service)]


@exam_monitor_router.get("/published")
def list_published_exams(teacher_id: TeacherId, service: Monitor) -> list[TeacherExamItem]:
    return service.list_exams(teacher_id)


@exam_monitor_router.get("/{exam_id}/monitor")
def monitor_exam(exam_id: ExamId, teacher_id: TeacherId, service: Monitor) -> MonitorResponse:
    overview = service.overview(exam_id, teacher_id)
    return MonitorResponse(
        server_now=center_local_now(), totals=overview.totals, exam=overview.exam,
        students=[StudentRow(**vars(s)) for s in overview.students],
    )


@exam_monitor_router.get("/{exam_id}/attempts/{attempt_id}/events")
def attempt_log(exam_id: ExamId, attempt_id: Annotated[int, Path(gt=0)], teacher_id: TeacherId,
                service: Monitor, response: Response, before: Annotated[int | None, Query(gt=0)] = None):
    response.headers["Cache-Control"] = "no-store"
    return service.event_log(exam_id, teacher_id, attempt_id, before)


@exam_monitor_router.get("/{exam_id}/addable-students")
def find_addable_students(
    exam_id: ExamId, teacher_id: TeacherId, service: Monitor, response: Response,
    q: Annotated[str, Query(min_length=2, max_length=100)],
) -> list[AddableStudent]:
    response.headers["Cache-Control"] = "private, no-store"
    return service.find_addable_students(exam_id, teacher_id, q)


@exam_monitor_router.post("/{exam_id}/students")
def add_exam_student(
    exam_id: ExamId, teacher_id: TeacherId, service: Control, request: AddExamStudentRequest,
) -> AddExamStudentResult:
    return service.add_student(exam_id, teacher_id, request.student_id, request.minutes_after_close)


@exam_monitor_router.delete("/{exam_id}/students/{student_id}", status_code=204)
def remove_exam_student(
    exam_id: ExamId, student_id: Annotated[int, Path(gt=0)], teacher_id: TeacherId, service: Control,
) -> None:
    service.remove_student(exam_id, teacher_id=teacher_id, student_id=student_id)


@exam_monitor_router.put("/{exam_id}/homework-deadline")
def change_homework_deadline(
    exam_id: ExamId, request: HomeworkDeadlineChange, teacher_id: TeacherId, service: Control,
) -> ActionResult:
    count = service.change_homework_deadline(exam_id, teacher_id=teacher_id, **request.model_dump())
    return ActionResult(extended_attempts=count)


@exam_monitor_router.put("/{exam_id}/info", status_code=204)
def update_exam_info(exam_id: ExamId, request: ExamInfoChange, teacher_id: TeacherId, service: Control) -> None:
    service.update_info(exam_id, teacher_id=teacher_id, **request.model_dump())


@exam_monitor_router.get("/{exam_id}/results.csv")
def export_results(exam_id: ExamId, teacher_id: TeacherId, service: Monitor, submitted_only: bool = False) -> Response:
    """Bảng đối soát: mỗi em một dòng, có mã biên nhận và mã băm bài nộp để so với biên nhận em giữ."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    if submitted_only:
        writer.writerow(["student_id", "ho_ten", "lop", "luot", "nop_luc", "diem", "diem_toi_da"])
        for s in service.results(exam_id, teacher_id):
            if not s.is_current:
                continue
            writer.writerow([
                s.student_id, _csv_text(s.full_name), _csv_text(s.class_name or "Giao riêng"), s.attempt_no,
                to_center_iso(s.submitted_at) if s.submitted_at else "", s.score, s.max_score,
            ])
    else:
        overview = service.overview(exam_id, teacher_id)
        writer.writerow(["student_id", "ho_ten", "trang_thai", "luot", "nop_luc", "diem", "diem_toi_da",
                         "ma_bien_nhan", "ma_bam_bai_nop", "so_lan_roi_man_hinh"])
        for s in overview.students:
            writer.writerow([
                s.student_id, _csv_text(s.full_name), s.state, s.attempt_no or "",
                to_center_iso(s.submitted_at) if s.submitted_at else "", s.score, s.max_score,
                s.receipt_code or "", s.content_digest or "", s.away_count,
            ])
    # BOM để Excel mở đúng tiếng Việt.
    return Response(
        "﻿" + buffer.getvalue(), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="ket-qua-ky-thi-{exam_id}.csv"', "Cache-Control": "no-store"},
    )


def _csv_text(value: str) -> str:
    return "'" + value if value.lstrip()[:1] in ("=", "+", "-", "@") or value.startswith(("\t", "\r", "\n")) else value


@exam_monitor_router.get("/{exam_id}/results")
def list_exam_results(exam_id: ExamId, teacher_id: TeacherId, service: Monitor, response: Response) -> list[ExamResultRow]:
    response.headers["Cache-Control"] = "private, no-store"
    return service.results(exam_id, teacher_id)


@exam_monitor_router.get("/{exam_id}/results/export")
def get_result_export(exam_id: ExamId, teacher_id: TeacherId, service: Monitor, response: Response) -> list[ExamResultExportRow]:
    response.headers["Cache-Control"] = "private, no-store"
    return service.result_export_rows(exam_id, teacher_id)


@exam_monitor_router.get("/{exam_id}/attempts/{attempt_id}/review")
def review_exam_result(
    exam_id: ExamId, attempt_id: Annotated[int, Path(gt=0)], teacher_id: TeacherId, service: Monitor, response: Response,
) -> ExamResultReview:
    response.headers["Cache-Control"] = "private, no-store"
    return service.review_result(exam_id, attempt_id, teacher_id)


@exam_monitor_router.post("/{exam_id}/extend")
def extend_exam(exam_id: ExamId, request: MinutesAndReason, teacher_id: TeacherId, service: Control) -> ActionResult:
    count = service.extend_exam(exam_id, minutes=request.minutes, teacher_id=teacher_id, reason=request.reason)
    return ActionResult(extended_attempts=count)


@exam_monitor_router.post("/{exam_id}/attempts/{attempt_id}/extend")
def extend_attempt(
    exam_id: ExamId, attempt_id: Annotated[int, Path(gt=0)], request: MinutesAndReason, teacher_id: TeacherId,
    service: Control,
) -> ActionResult:
    deadline = service.extend_attempt(
        attempt_id, minutes=request.minutes, teacher_id=teacher_id, reason=request.reason, exam_id=exam_id
    )
    return ActionResult(deadline_at=deadline, attempt_id=attempt_id)


_pending_submissions = {}


async def _collect_submissions(factory, exam_id, teacher_id, attempt_id, reason, assistant=None):
    # Group only authenticated requests for the same owner, room and database.
    key = asyncio.get_running_loop(), factory, exam_id, teacher_id, assistant
    group = _pending_submissions.get(key)
    if group is None:
        reasons = {}

        def submit():
            with factory() as db:
                return get_control_service(db, assistant).force_submit_group(exam_id, teacher_id, reasons)

        async def collect():
            try:
                await asyncio.sleep(0.04)
            finally:
                if _pending_submissions.get(key) is group:
                    del _pending_submissions[key]
            outcomes = await run_in_threadpool(submit)
            notify_change(("exam-timing", factory, exam_id))
            return outcomes

        task = asyncio.create_task(collect())
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        group = _pending_submissions[key] = reasons, task
    reasons, task = group
    duplicate = attempt_id in reasons
    reasons.setdefault(attempt_id, reason)
    if len(reasons) >= 300:
        del _pending_submissions[key]
    outcome = (await asyncio.shield(task))[attempt_id]
    if isinstance(outcome, Exception):
        raise outcome
    if duplicate:
        raise AttemptClosed("Lượt thi đã được nộp.", receipt_code=outcome.receipt_code)
    return outcome


@exam_monitor_router.post("/{exam_id}/attempts/{attempt_id}/force-submit")
async def force_submit(
    exam_id: ExamId, attempt_id: Annotated[int, Path(gt=0)], request: ReasonOnly,
    identity: Annotated[LoginIdentity, Depends(live_identity)], factory=Depends(get_session_factory),
) -> ActionResult:
    teacher_id = require_teacher_access(identity)
    assistant = teacher_id if identity.role == UserRole.TEACHING_ASSISTANT else None
    result = await _collect_submissions(factory, exam_id, teacher_id, attempt_id, request.reason, assistant)
    return ActionResult(attempt_id=attempt_id, receipt_code=result.receipt_code, score=result.score)


@exam_monitor_router.post("/{exam_id}/attempts/{attempt_id}/reopen")
def reopen_attempt(
    exam_id: ExamId, attempt_id: Annotated[int, Path(gt=0)], request: MinutesAndReason, teacher_id: TeacherId,
    service: Control,
) -> ActionResult:
    deadline = service.reopen_attempt(
        attempt_id, minutes=request.minutes, teacher_id=teacher_id, reason=request.reason, exam_id=exam_id
    )
    return ActionResult(deadline_at=deadline, attempt_id=attempt_id)


@exam_monitor_router.post("/{exam_id}/students/{student_id}/extra-attempt")
def open_extra_attempt(
    exam_id: ExamId, student_id: Annotated[int, Path(gt=0)], request: ExtraAttemptRequest, teacher_id: TeacherId,
    service: Control,
) -> ActionResult:
    attempt_id = service.open_extra_attempt(
        exam_id, student_id, teacher_id=teacher_id, reason=request.reason, minutes=request.minutes,
        previous_attempt_id=request.previous_attempt_id,
    )
    return ActionResult(attempt_id=attempt_id)


@exam_monitor_router.get("/{exam_id}/late-submissions")
def list_late_submissions(exam_id: ExamId, teacher_id: TeacherId, service: Monitor) -> list[LateSubmissionItem]:
    return service.late_submissions(exam_id, teacher_id)


@exam_monitor_router.post("/{exam_id}/late-submissions/{late_id}/decision")
def decide_late_submission(
    exam_id: ExamId, late_id: Annotated[int, Path(gt=0)], request: LateDecisionRequest, teacher_id: TeacherId,
    service: Control,
) -> ActionResult:
    result = service.decide_late_submission(
        exam_id, late_id, accept=request.accept, teacher_id=teacher_id, reason=request.reason,
        official_digest=request.official_digest,
    )
    return ActionResult(
        attempt_id=result.attempt_id if result else None, receipt_code=result.receipt_code if result else None,
        score=result.score if result else None,
    )


@exam_monitor_router.post("/{exam_id}/cancel")
def cancel_exam(exam_id: ExamId, request: ReasonOnly, teacher_id: TeacherId, service: Control) -> ActionResult:
    service.cancel_exam(exam_id, teacher_id=teacher_id, reason=request.reason)
    return ActionResult()


@exam_monitor_router.put("/{exam_id}/schedule")
def reschedule(exam_id: ExamId, request: ScheduleChange, teacher_id: TeacherId, service: Control) -> ActionResult:
    service.reschedule(exam_id, teacher_id=teacher_id, **request.model_dump())
    return ActionResult()


@exam_monitor_router.put("/{exam_id}/results-visibility")
def set_results_visibility(
    exam_id: ExamId, request: ResultsVisibilityRequest, teacher_id: TeacherId, service: Control,
) -> ActionResult:
    service.set_results_visible_at(exam_id, teacher_id=teacher_id, at=request.visible_at)
    return ActionResult()


@exam_monitor_router.put("/{exam_id}/results-publication-schedule")
def schedule_results(
    exam_id: ExamId, request: ResultsVisibilityRequest, teacher_id: TeacherId, service: Control,
) -> ActionResult:
    service.schedule_results(exam_id, teacher_id=teacher_id, at=request.visible_at)
    return ActionResult()


@exam_monitor_router.post("/{exam_id}/release-results")
def release_results(exam_id: ExamId, teacher_id: TeacherId, service: Control) -> ActionResult:
    service.release_results(exam_id, teacher_id=teacher_id)
    return ActionResult()
