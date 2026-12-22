from typing import Annotated

from fastapi import APIRouter, Depends, Path, Request, Response

from app.core.dependencies import assigned_assistant, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import InvalidProfile, ProfileChanged, ProfileNotFound
from .repository import StudentProfileRepository
from .schemas import StudentProfile
from .service import StudentProfileService

router = APIRouter(
    prefix="/teacher/students/{student_id}/profile",
    dependencies=[Depends(require_teacher_access)],
    route_class=mapped_error_route({ProfileNotFound: 404, ProfileChanged: 409, InvalidProfile: 422}),
)
StudentId = Annotated[int, Path(gt=0)]


def get_service(db: DbSession, assistant: Annotated[int | None, Depends(assigned_assistant)]) -> StudentProfileService:
    return StudentProfileService(StudentProfileRepository(db, assistant))


ProfileService = Annotated[StudentProfileService, Depends(get_service)]


@router.get("")
def get_profile(student_id: StudentId, service: ProfileService, response: Response) -> StudentProfile:
    response.headers["Cache-Control"] = "no-store"
    return service.get(student_id)


@router.put("")
def update_profile(student_id: StudentId, data: StudentProfile, service: ProfileService, request: Request) -> StudentProfile:
    saved, renamed = service.update(student_id, data)
    request.state.profile_renamed = renamed
    return saved
