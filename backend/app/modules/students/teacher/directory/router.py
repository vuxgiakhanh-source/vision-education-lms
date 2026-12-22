from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.responses import private_json
from app.database.database import DbSession
from app.modules.classes.teacher.attendance.router import get_teacher_attendance_service
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService

from ..results.repository import StudentResultsRepository
from ..results.service import StudentResultsService
from .repository import StudentDirectoryRepository
from .service import StudentDirectoryService

router = APIRouter(prefix="/teacher/students")


def get_directory_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)],
                          attendance: TeacherAttendanceService = Depends(get_teacher_attendance_service)):
    return StudentDirectoryService(StudentDirectoryRepository(db, assistant), attendance,
                                   StudentResultsService(StudentResultsRepository(db)))


@router.get("")
def directory(request: Request, teacher_id: int = Depends(require_teacher_access),
              service: StudentDirectoryService = Depends(get_directory_service)):
    return private_json(request, service.directory(teacher_id))
