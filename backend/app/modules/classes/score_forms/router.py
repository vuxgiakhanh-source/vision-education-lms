import asyncio
import json
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from app.core.dependencies import (
    LoginIdentity,
    assigned_assistant,
    get_login_identity,
    live_identity,
    require_student_access,
    require_teacher_access,
)
from app.core.enums.user_role import UserRole
from app.core.http_errors import mapped_error_route
from app.core.realtime import change_stream, event_stream, read_for_user
from app.database.database import DbSession, get_session_factory
from app.modules.classes.teacher.attendance.router import get_teacher_attendance_service

from .exceptions import FormConflict, FormForbidden, FormUnavailable
from .repository import ScoreFormRepository
from .schemas import Close, DeleteForm, FormVersion, Items, RenameItem, Submission
from .service import ScoreFormService


def no_cache(response: Response):
    response.headers["Cache-Control"] = "no-store"


router = APIRouter(dependencies=[Depends(no_cache)], route_class=mapped_error_route({
    FormConflict: 409, FormUnavailable: 404, FormForbidden: 403,
}))
Teacher = Annotated[int, Depends(require_teacher_access)]
Assistant = Annotated[int | None, Depends(assigned_assistant)]
Student = Annotated[int, Depends(require_student_access)]


def service(db: DbSession, assistant: Assistant):
    role = UserRole.TEACHER if assistant is None else UserRole.TEACHING_ASSISTANT
    return ScoreFormService(ScoreFormRepository(db), get_teacher_attendance_service(db, assistant), role=role)


def student_service(db: DbSession):
    # Student reads and writes are scoped by student ID and attendance, not staff duty.
    return ScoreFormService(ScoreFormRepository(db), get_teacher_attendance_service(db, None), role=UserRole.STUDENT)


TeacherService = Annotated[ScoreFormService, Depends(service)]
Factory = Annotated[sessionmaker[Session], Depends(get_session_factory)]


# One pending batch per event loop and database. No session is held while waiting for readers.
_batches = {}
BATCH_SECONDS = 0.5
STREAM_SECONDS = 30


def _read_batch(factory, watchers):
    with factory() as db:
        return student_service(db).updates(watchers)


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
async def student_stream(factory: Factory, identity: Annotated[LoginIdentity, Depends(live_identity)]):
    return event_stream(_student_events(factory, require_student_access(identity), identity.access_version))


@router.get("/teacher/score-forms/{sid}/stream")
def teacher_stream(sid: int, teacher: Teacher, assistant: Assistant, factory: Factory,
                   identity: Annotated[LoginIdentity, Depends(get_login_identity)]):
    version = identity.access_version

    def read(previous=...):
        with factory() as db:
            forms = service(db, assistant)
            state = forms.teacher_state(sid)
            if state == previous:
                return state, None
            sheet = forms.view(sid, teacher=teacher, access_version=version)
            return state, json.dumps(sheet, separators=(",", ":"))

    return change_stream((factory, teacher, version, sid), read, FormUnavailable, interval=0.5)


@router.get("/teacher/score-forms/{sid}")
def view(sid: int, teacher: Teacher, forms: TeacherService):
    return forms.view(sid, teacher=teacher)


@router.delete("/teacher/score-forms/{sid}", status_code=204)
def remove(sid: int, data: DeleteForm, forms: TeacherService):
    forms.remove(sid, data)


@router.post("/teacher/score-forms/{sid}/items", status_code=204)
def add(sid: int, teacher: Teacher, data: Items, forms: TeacherService):
    forms.add(sid, teacher, data)


@router.put("/teacher/score-forms/{sid}/items/{item_id}", status_code=204)
def rename_item(sid: int, item_id: int, data: RenameItem, forms: TeacherService):
    forms.rename_item(sid, item_id, data)


@router.delete("/teacher/score-forms/{sid}/items/{item_id}", status_code=204)
def remove_item(sid: int, item_id: int, data: FormVersion, forms: TeacherService):
    forms.remove_item(sid, item_id, data)


@router.put("/teacher/score-forms/{sid}/students/{uid}", status_code=204)
def correct(sid: int, uid: int, data: Submission, forms: TeacherService):
    forms.submit(sid, uid, data)


@router.post("/teacher/score-forms/{sid}/close", status_code=204)
def close(sid: int, data: Close, forms: TeacherService):
    forms.close(sid, data)


@router.get("/student/score-forms")
def available(student: Student, forms: Annotated[ScoreFormService, Depends(student_service)]):
    return forms.available(student)


def _read_sheets(factory, viewers, sid):
    with factory() as db:
        try:
            return student_service(db).student_sheets(sid, viewers)
        except FormUnavailable:
            return {}


async def _sheet_events(factory, viewer, sid):
    previous = None
    started = last = monotonic()
    while previous is None or monotonic() - started < STREAM_SECONDS:
        sheet = await read_for_user(factory, _read_sheets, viewer, sid)
        if sheet is None:
            yield "data: null\n\n"
            return
        if sheet != previous:
            previous = sheet
            yield f"data: {json.dumps(sheet, separators=(',', ':'))}\n\n"
            last = monotonic()
        elif monotonic() - last >= 10:
            yield ": keepalive\n\n"
            last = monotonic()
        await asyncio.sleep(BATCH_SECONDS)


@router.get("/student/score-forms/{sid}/stream")
async def own_stream(sid: int, factory: Factory, identity: Annotated[LoginIdentity, Depends(live_identity)]):
    viewer = (require_student_access(identity), identity.access_version)
    return event_stream(_sheet_events(factory, viewer, sid))


@router.get("/student/score-forms/{sid}")
async def own(sid: int, factory: Factory, identity: Annotated[LoginIdentity, Depends(live_identity)]):
    viewer = (require_student_access(identity), identity.access_version)
    sheet = await read_for_user(factory, _read_sheets, viewer, sid)
    if sheet is None:
        raise FormUnavailable("Phiếu chỉ dành cho học sinh có mặt.")
    return sheet


_writes = {}


def _save_scores(factory, sid, submissions):
    with factory() as db:
        return student_service(db).submit_batch(sid, submissions)


async def _collect_scores(key, submissions):
    try:
        await asyncio.sleep(0.025)
    finally:
        _writes.pop(key, None)
    _, factory, sid = key
    return await run_in_threadpool(_save_scores, factory, sid, submissions)


@router.put("/student/score-forms/{sid}", status_code=204)
async def submit(sid: int, data: Submission, factory: Factory, identity: Annotated[LoginIdentity, Depends(live_identity)]):
    uid = require_student_access(identity)
    loop = asyncio.get_running_loop()
    key = loop, factory, sid
    # A second write from the same student must compare against the first
    # committed result, never replace its payload in the pending batch.
    while key in _writes and uid in _writes[key][0]:
        await asyncio.shield(_writes[key][1])
    if key not in _writes:
        submissions = {}
        task = loop.create_task(_collect_scores(key, submissions))
        task.add_done_callback(lambda done: None if done.cancelled() else done.exception())
        _writes[key] = submissions, task
    submissions, task = _writes[key]
    submissions[uid] = data
    errors = await asyncio.shield(task)
    if uid in errors:
        raise errors[uid]
