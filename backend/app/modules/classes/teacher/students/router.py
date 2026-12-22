from typing import Annotated

from fastapi import APIRouter, Depends, Request
from pydantic import PositiveInt

from app.core import clock
from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.core.responses import private_json
from app.database.database import DbSession
from app.modules.classes.teacher.access import require_class
from app.modules.classes.teacher.attendance.router import get_teacher_attendance_service
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.students.teacher.results.repository import StudentResultsRepository
from app.modules.students.teacher.results.service import StudentResultsService

from .exceptions import ClassNotFound, PlacementConflict
from .repository import ClassStudentsRepository
from .schemas import AddStudents
from .service import ClassStudentsService

router = APIRouter(
    prefix="/teacher/classes/{class_id}/students",
    dependencies=[Depends(require_teacher_access), Depends(require_class)],
    route_class=mapped_error_route({ClassNotFound: 404, PlacementConflict: 409}),
)


def get_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> ClassStudentsService:
    return ClassStudentsService(ClassStudentsRepository(db), assistant)


Service = Annotated[ClassStudentsService, Depends(get_service)]


@router.get("")
def roster(class_id: PositiveInt, service: Service, db: DbSession, request: Request,
           teacher_id: Annotated[int, Depends(require_teacher_access)],
           attendance: Annotated[TeacherAttendanceService, Depends(get_teacher_attendance_service)]):
    data = service.roster(class_id)
    if data["members"]:
        summaries = attendance.directory_summaries(clock.center_local_now(), data["members"])
        for member in data["members"]:
            member["attendance"] = summaries.get(member["id"])
        StudentResultsService(StudentResultsRepository(db)).enrich_directory(teacher_id, data["members"])
        for member in data["members"]:
            member.pop("promoted_at")
            member.pop("_archived")
    return private_json(request, data)


@router.post("", status_code=204)
def add_students(class_id: PositiveInt, service: Service, data: AddStudents) -> None:
    service.add(class_id, data)
