from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.clock import center_local_now
from app.core.config import settings
from app.core.dependencies import LoginIdentity, live_identity, require_student_access
from app.core.realtime import read_for_user
from app.database.database import get_session_factory

from .repository import StudentClassRepository
from .schemas import StudentClassMembers

router = APIRouter(prefix="/student/class")


def _read_members(factory, ids):
    with factory() as db:
        repo = StudentClassRepository(db)
        now = center_local_now()
        rosters = {}
        result = {}
        for uid, classroom in repo.current_classes(ids, now).items():
            if classroom.id not in rosters:
                members = repo.members(classroom.id, classroom.grade, now)
                rosters[classroom.id] = ([name for _, name in members],
                                         {student: index for index, (student, _) in enumerate(members)},
                                         repo.active_user_name(classroom.assistant_id))
            names, positions, assistant = rosters[classroom.id]
            result[uid] = StudentClassMembers(
                class_name=classroom.name, teacher_name=settings.center_teacher_name or None,
                assistant_name=assistant,
                names=names, my_index=positions.get(uid),
            )
        return result


@router.get("/members")
async def class_members(response: Response, identity: Annotated[LoginIdentity, Depends(live_identity)],
                        factory=Depends(get_session_factory)) -> StudentClassMembers | None:
    response.headers["Cache-Control"] = "no-store"
    return await read_for_user(factory, _read_members, require_student_access(identity))
