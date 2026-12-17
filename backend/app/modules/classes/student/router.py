from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.clock import center_local_now
from app.core.dependencies import require_student_access
from app.database.database import DbSession

from .repository import StudentClassRepository
from .schemas import StudentClassMembers


router = APIRouter(prefix="/student/class")
StudentId = Annotated[int, Depends(require_student_access)]


@router.get("/members")
def class_members(student_id: StudentId, db: DbSession, response: Response) -> StudentClassMembers | None:
    response.headers["Cache-Control"] = "no-store"
    repo = StudentClassRepository(db)
    now = center_local_now()
    classroom = repo.current_class(student_id, now)
    if classroom is None:
        return None
    members = repo.members(classroom.id, classroom.grade, now)
    return StudentClassMembers(
        class_name=classroom.name,
        names=[name for _, name in members],
        my_index=next((index for index, (uid, _) in enumerate(members) if uid == student_id), None),
    )
