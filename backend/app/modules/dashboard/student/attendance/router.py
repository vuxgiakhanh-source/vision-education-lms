from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response, status

from app.core.dependencies import require_student_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.classes.teacher.attendance.repository import TeacherAttendanceRepository
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.schedule.student.repository import ScheduleRepository
from app.modules.schedule.student.temporary_transfers.repository import TemporaryTransferRepository

from .exceptions import StudentCheckInConflict
from .repository import StudentAttendanceRepository
from .schemas import StudentAttendanceResponse, StudentAttendanceTotals
from .service import StudentAttendanceService


student_attendance_router = APIRouter(
    prefix="/student/attendance",
    route_class=mapped_error_route({StudentCheckInConflict: status.HTTP_409_CONFLICT}),
)
StudentId = Annotated[int, Depends(require_student_access)]


def get_student_attendance_service(db: DbSession) -> StudentAttendanceService:
    return StudentAttendanceService(
        StudentAttendanceRepository(db), ScheduleRepository(db),
        TeacherAttendanceService(TeacherAttendanceRepository(db), TemporaryTransferRepository(db)),
    )


AttendanceService = Annotated[StudentAttendanceService, Depends(get_student_attendance_service)]


@student_attendance_router.get("/current")
def get_current(student_id: StudentId, service: AttendanceService, response: Response) -> StudentAttendanceResponse:
    response.headers["Cache-Control"] = "no-store"
    return service.get_current(student_id)


@student_attendance_router.get("/totals")
def get_totals(student_id: StudentId, service: AttendanceService, response: Response) -> StudentAttendanceTotals:
    response.headers["Cache-Control"] = "no-store"
    return service.get_totals(student_id)


@student_attendance_router.put("/{session_id}/check-in")
def check_in(
    session_id: Annotated[int, Path(gt=0)], student_id: StudentId, service: AttendanceService,
) -> StudentAttendanceResponse:
    return service.check_in(student_id, session_id)
