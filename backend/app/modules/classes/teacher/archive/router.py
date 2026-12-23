from typing import Annotated

from fastapi import APIRouter, Depends, Response, HTTPException
from app.core.changes import publish
from app.core.http_errors import mapped_error_route
from app.modules.admin.router import Admin
from app.modules.admin.exceptions import Conflict, Denied
from app.modules.schedule.student.exceptions import StudentGradeNotFoundException
from app.modules.students.teacher.enrollment.exceptions import EnrollmentConflict, EnrollmentForbidden
from app.modules.students.teacher.enrollment.repository import EnrollmentRepository
from app.modules.students.teacher.enrollment.service import EnrollmentService
from app.modules.students.teacher.enrollment.schemas import EnrollmentChange, EnrollmentOptions

from app.core.dependencies import get_login_identity, LoginIdentity, require_archive_access
from app.core.enums.user_role import UserRole
from app.database.database import DbSession
from .repository import ArchiveRepository
from .schemas import ArchivedClass, FormerStudent
from .service import ArchiveService

router = APIRouter(prefix="/teacher/archive", dependencies=[Depends(require_archive_access)],
                   route_class=mapped_error_route({Conflict: 409, Denied: 403, EnrollmentConflict: 409,
                                                  EnrollmentForbidden: 403, StudentGradeNotFoundException: 404}))


@router.get("/students")
def students(db: DbSession, response: Response, identity: Annotated[LoginIdentity, Depends(get_login_identity)]) -> list[FormerStudent]:
    response.headers["Cache-Control"] = "private, no-store"
    return ArchiveService(ArchiveRepository(db)).former_students(admin=identity.role == UserRole.ADMIN)


@router.post("/students/{uid}/unlock", status_code=204)
def unlock(uid: int, version: int, service: Admin):
    service.unlock_student(uid, version)
    publish(("directory", "account", f"account-{uid}", f"profile-{uid}", "roster"))


@router.get("/students/{uid}/enrollment")
def options(uid: int, db: DbSession, response: Response) -> EnrollmentOptions:
    response.headers["Cache-Control"] = "private, no-store"
    return EnrollmentService(EnrollmentRepository(db), None).options(uid)


@router.post("/students/{uid}/enrollment", status_code=204)
def change(uid: int, body: EnrollmentChange, db: DbSession):
    if body.action not in ("resume", "assign"):
        raise HTTPException(403, "Chỉ được cho học lại hoặc xếp lớp.")
    EnrollmentService(EnrollmentRepository(db), None).change(uid, body)
    publish(("directory", "roster", "classes", "reports", "schedule", f"profile-{uid}", f"personal-{uid}"))


@router.get("")
def archive(db: DbSession, response: Response, viewer_id: Annotated[int, Depends(require_archive_access)]) -> list[ArchivedClass]:
    response.headers["Cache-Control"] = "private, no-store"
    return ArchiveService(ArchiveRepository(db)).list_classes(viewer_id)
