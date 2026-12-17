from fastapi import APIRouter, Depends, Response

from app.core.dependencies import require_teacher_access
from app.database.database import DbSession
from app.modules.classes.teacher.attendance.router import get_teacher_attendance_service
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from ..results.repository import StudentResultsRepository
from ..results.service import StudentResultsService
from .repository import StudentDirectoryRepository
from .service import StudentDirectoryService

router = APIRouter(prefix="/teacher/students")


@router.get("")
def directory(db: DbSession, response: Response, teacher_id: int = Depends(require_teacher_access),
              attendance: TeacherAttendanceService = Depends(get_teacher_attendance_service)):
    response.headers["Cache-Control"] = "no-store"
    service = StudentDirectoryService(StudentDirectoryRepository(db), attendance,
                                      StudentResultsService(StudentResultsRepository(db)))
    return service.directory(teacher_id)
