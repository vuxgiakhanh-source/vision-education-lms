from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.dependencies import require_student_access, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.classes.teacher.attendance.router import get_teacher_attendance_service

from .exceptions import FormConflict, FormUnavailable
from .repository import ScoreFormRepository
from .schemas import Close, DeleteForm, Items, Submission
from .service import ScoreFormService


def no_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(dependencies=[Depends(no_cache)], route_class=mapped_error_route({
    FormConflict: 409, FormUnavailable: 404,
}))
Teacher = Annotated[int, Depends(require_teacher_access)]
Student = Annotated[int, Depends(require_student_access)]


def service(db: DbSession):
    return ScoreFormService(ScoreFormRepository(db), get_teacher_attendance_service(db))


Service = Annotated[ScoreFormService, Depends(service)]


@router.get("/teacher/score-forms/{sid}")
def view(sid: int, teacher: Teacher, forms: Service):
    return forms.view(sid, teacher=teacher)


@router.delete("/teacher/score-forms/{sid}", status_code=204)
def remove(sid: int, teacher: Teacher, data: DeleteForm, forms: Service):
    forms.remove(sid, teacher, data)


@router.post("/teacher/score-forms/{sid}/items", status_code=204)
def add(sid: int, teacher: Teacher, data: Items, forms: Service):
    forms.add(sid, teacher, data)


@router.put("/teacher/score-forms/{sid}/students/{uid}", status_code=204)
def correct(sid: int, uid: int, teacher: Teacher, data: Submission, forms: Service):
    forms.submit(sid, uid, data, teacher)


@router.post("/teacher/score-forms/{sid}/close", status_code=204)
def close(sid: int, teacher: Teacher, data: Close, forms: Service):
    forms.close(sid, teacher, data)


@router.get("/student/score-forms")
def available(student: Student, forms: Service):
    return forms.available(student)


@router.get("/student/score-forms/{sid}")
def own(sid: int, student: Student, forms: Service):
    return forms.view(sid, student=student)


@router.put("/student/score-forms/{sid}", status_code=204)
def submit(sid: int, student: Student, data: Submission, forms: Service):
    forms.submit(sid, student, data)
