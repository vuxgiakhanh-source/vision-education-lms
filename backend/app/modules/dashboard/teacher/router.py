from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.changes import publish
from app.core.dependencies import (
    LoginIdentity,
    get_login_identity,
    require_teacher_access,
)
from app.core.enums.user_role import UserRole
from app.database.database import DbSession
from app.modules.students.teacher.directory.router import get_directory_service
from app.modules.students.teacher.directory import StudentDirectoryService

from .repository import DashboardRepository
from .schemas import AttentionSummary, ReminderRequest, TeacherTasks
from .service import DashboardService

teacher_dashboard_router = APIRouter(prefix="/teacher/dashboard")


@teacher_dashboard_router.get("/attention")
def get_attention(response: Response, db: DbSession, teacher_id: Annotated[int, Depends(require_teacher_access)],
                  service: Annotated[StudentDirectoryService, Depends(get_directory_service)]) -> AttentionSummary:
    response.headers["Cache-Control"] = "no-store"
    return DashboardService(DashboardRepository(db)).attention(teacher_id, service.directory(teacher_id))


@teacher_dashboard_router.get("/tasks")
def get_tasks(response: Response, db: DbSession, identity: Annotated[LoginIdentity, Depends(get_login_identity)],
              teacher_id: Annotated[int, Depends(require_teacher_access)]) -> TeacherTasks:
    response.headers["Cache-Control"] = "no-store"
    teacher = identity.role == UserRole.TEACHER
    return DashboardService(DashboardRepository(db)).tasks(
        teacher_id, include_finance=teacher, assistant=None if teacher else identity.user_id)


@teacher_dashboard_router.put("/attention/{student_id}/reminder", status_code=204)
def remind(student_id: int, request: ReminderRequest, db: DbSession,
           teacher_id: Annotated[int, Depends(require_teacher_access)],
           directory: Annotated[StudentDirectoryService, Depends(get_directory_service)]):
    if not DashboardService(DashboardRepository(db)).remind(teacher_id, student_id, request.version, directory):
        raise HTTPException(409, "Cảnh báo đã thay đổi hoặc tài khoản không còn hoạt động.")
    publish((f"notices-{student_id}", "directory"))
