from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.responses import private_json
from app.database.database import DbSession
from app.modules.classes.teacher.attendance.router import get_teacher_attendance_service
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService

from . import StudentDirectoryService, directory_service

router = APIRouter(prefix="/teacher/students")


def get_directory_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)],
                          attendance: TeacherAttendanceService = Depends(get_teacher_attendance_service)):
    return directory_service(db, assistant, attendance)


@router.get("")
def directory(request: Request, teacher_id: int = Depends(require_teacher_access),
              service: StudentDirectoryService = Depends(get_directory_service)):
    return private_json(request, service.directory(teacher_id))
