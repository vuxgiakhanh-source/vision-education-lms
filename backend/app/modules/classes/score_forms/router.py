import asyncio
import json
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import LoginIdentity, get_login_identity, require_student_access, require_teacher_access
from app.core.http_errors import mapped_error_route
from app.core.realtime import change_stream, event_stream
from app.database.database import DbSession, get_session_factory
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


Factory = Annotated[sessionmaker[Session], Depends(get_session_factory)]


# One pending batch per event loop and database. No session is held while waiting for readers.
_batches = {}
BATCH_SECONDS = 0.5
STREAM_SECONDS = 30


def _read_batch(factory, watchers):
    with factory() as db:
        return service(db).updates(watchers)


async def _flush(key):
    _, factory = key
    batch = [entry for entry in _batches.pop(key) if not entry[0].cancelled()]
    if not batch:
        return
    try:
        watchers = [(uid, previous) for _, uid, _, previous in batch]
        states, lists = await run_in_threadpool(_read_batch, factory, watchers)
    except Exception as exc:
        for future, *_ in batch:
            if not future.done():
                future.set_exception(exc)
        return
    for future, uid, version, previous in batch:
        if not future.done():
            state = states.get(uid, {})
            lessons = lists.get((uid, version), []) if state != previous else None
            future.set_result((state, lessons))


async def _student_events(factory, student, version):
    loop = asyncio.get_running_loop()
    key = loop, factory
    previous = None
    started = last = monotonic()
    while previous is None or monotonic() - started < STREAM_SECONDS:
        future = loop.create_future()
        if key not in _batches:
            _batches[key] = []
            loop.call_later(BATCH_SECONDS, lambda: loop.create_task(_flush(key)))
        _batches[key].append((future, student, version, previous))
        previous, lessons = await future
        if lessons is not None:
            payload = json.dumps(lessons, default=lambda dt: dt.isoformat(), separators=(",", ":"))
            yield f"data: {payload}\n\n"
        elif monotonic() - last >= 10:
            yield ": keepalive\n\n"
        else:
            continue
        last = monotonic()


@router.get("/student/score-forms/stream")
def student_stream(student: Student, factory: Factory, identity: Annotated[LoginIdentity, Depends(get_login_identity)]):
    return event_stream(_student_events(factory, student, identity.access_version))


@router.get("/teacher/score-forms/{sid}/stream")
def teacher_stream(sid: int, teacher: Teacher, factory: Factory,
                   identity: Annotated[LoginIdentity, Depends(get_login_identity)]):
    version = identity.access_version

    def read(previous=...):
        with factory() as db:
            forms = service(db)
            state = forms.teacher_state(sid, teacher)
            if state == previous:
                return state, None
            sheet = forms.view(sid, teacher=teacher, access_version=version)
            return state, json.dumps(sheet, separators=(",", ":"))

    return change_stream((factory, teacher, version, sid), read, FormUnavailable)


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
