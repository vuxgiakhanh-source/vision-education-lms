import asyncio
import json
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import sessionmaker
from starlette.concurrency import run_in_threadpool

from app.core.changes import publish
from app.core.clock import center_local_now
from app.core.dependencies import (
    LoginIdentity,
    get_login_identity,
    live_identity,
    require_teacher_access,
    security,
)
from app.core.enums.user_role import UserRole
from app.core.http_errors import mapped_error_route
from app.core.realtime import event_stream, grouped_write
from app.database.database import DbSession, get_session_factory

from app.core.system_settings import Options, options

from .exceptions import Conflict, Denied
from .journal.repository import journal
from .monitor.repository import host, live_sample, monitor
from .online.repository import snapshot
from .operations.repository import operations
from .overview.repository import overview, presence
from .repository import AdminRepository
from .schemas import Change, CreatePerson, Pulse, SaveOptions
from .service import AdminService


def private(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


Identity = Annotated[LoginIdentity, Depends(get_login_identity)]


def require_admin(identity: Identity):
    if identity.role != UserRole.ADMIN or identity.must_change_password:
        raise Denied("Chỉ quản trị viên được vào khu vực này.")


errors = mapped_error_route({Conflict: 409, Denied: 403})
router = APIRouter(prefix="/admin", dependencies=[Depends(private), Depends(require_admin)], route_class=errors)
activity_router = APIRouter(dependencies=[Depends(private)], route_class=errors)


def admin(request: Request, identity: Identity, db: DbSession):
    if identity.must_change_password or identity.role == UserRole.STUDENT:
        raise Denied("Không có quyền quản trị.")
    return AdminService(AdminRepository(db), identity, request.client.host if request.client else None)


Admin = Annotated[AdminService, Depends(admin)]


def _pulses(factory, items):
    with factory() as db:
        with db.begin():
            AdminRepository(db).pulses(items)
            config = options(db)
    return [config] * len(items)


# Hộp xác nhận khóa ở Bảng lương: khóa không gỡ lớp và buổi đang giao, nên cô cần thấy để phân công lại.
@activity_router.get("/teacher/assistants/{uid}/lock")
def lock_preview(uid: int, service: Admin, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return service.lock_preview(uid)


@activity_router.put("/teacher/assistants/{uid}/lock", status_code=204)
def lock_assistant(uid: int, version: Annotated[int, Query(ge=0)], service: Admin, request: Request):
    service.lock_assistant(uid, version)
    # Service đã ghi nhật ký chi tiết "Khóa"; không để middleware ghi thêm một dòng chung chung.
    request.state.attendance_audited = True
    publish(("directory", "admin_access", "account", f"account-{uid}", f"profile-{uid}", "roster", "schedule"))


@activity_router.post("/activity/pulse")
async def pulse(request: Request, identity: Annotated[LoginIdentity, Depends(live_identity)],
                body: Pulse, factory=Depends(get_session_factory)):
    if identity.must_change_password:
        raise Denied("Vui lòng đổi mật khẩu.")
    now = center_local_now()
    config = await grouped_write(factory, _pulses, (
        identity.user_id, body, now, request.headers.get("user-agent", ""), request.client.host if request.client else None,
    ))
    visible = config.maintenance and config.start <= now < config.end
    response = {"notice": config.notice if visible else "", "contact": config.contact}
    if identity.role in (UserRole.TEACHER, UserRole.TEACHING_ASSISTANT):
        response.update(exam_mb=config.exam_mb, material_mb=config.material_mb)
    return response


@activity_router.get("/teacher/access", dependencies=[Depends(require_teacher_access)])
def teacher_access(service: Admin, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    _, rights, _ = service.access()
    return {"accounts": rights.accounts, "journal": rights.journal}


@router.get("/access")
def access(service: Admin):
    config, rights, _ = service.access()
    return {"root": service.root, "name": config.name, **rights.model_dump()}


@router.get("/overview")
def summary(service: Admin, days: Literal["1", "7", "30"] = "1", chart: Literal["1", "7", "30"] = "1"):
    return overview(service, int(days), int(chart))


@router.get("/overview/stream")
def stream_overview(request: Request, service: Admin,
                    credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
                    factory: Annotated[sessionmaker, Depends(get_session_factory)],
                    days: Literal["1", "7", "30"] = "1", chart: Literal["1", "7", "30"] = "1"):
    role = service.identity.role

    def read(full):
        identity = get_login_identity(request, credentials, factory)
        if identity.role != role or identity.must_change_password:
            raise Denied("Phiên quản trị đã thay đổi.")
        with factory() as db:
            current = AdminService(AdminRepository(db), identity, None)
            if not full:
                return {"presence": presence(db, center_local_now())}
            payload = {"summary": overview(current, int(days), int(chart))}
            if current.root:
                payload["history"] = monitor(db, options(db), 15)
            return payload

    async def events():
        tick = 0
        while True:
            try:
                frame = await run_in_threadpool(read, tick % 10 == 0)
            except (Denied, HTTPException):
                yield "data: revoked\n\n"
                return
            yield "data: " + json.dumps(jsonable_encoder(frame)) + "\n\n"
            tick += 1
            await asyncio.sleep(3)

    return event_stream(events())


@router.get("/operations")
def read_operations(service: Admin):
    config, _, _ = service.access("root")
    return {**operations(service.db), "disk_threshold": config.disk}


@router.get("/online/stream")
def stream_online(request: Request, service: Admin,
                  credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
                  factory: Annotated[sessionmaker, Depends(get_session_factory)]):
    service.access("root")
    service.db.rollback()

    def read():
        identity = get_login_identity(request, credentials, factory)
        if identity.role != UserRole.ADMIN or identity.must_change_password:
            raise Denied("Phiên quản trị đã thay đổi.")
        with factory() as db:
            return snapshot(AdminRepository(db), center_local_now())

    async def events():
        while True:
            try:
                data = await run_in_threadpool(read)
            except (Denied, HTTPException):
                yield "data: revoked\n\n"
                return
            yield "data: " + json.dumps({"online": data}, ensure_ascii=False) + "\n\n"
            await asyncio.sleep(3)

    return event_stream(events())


@router.get("/accounts")
def accounts(service: Admin):
    return service.accounts()


@router.post("/accounts", status_code=201)
def create(body: CreatePerson, service: Admin):
    if not service.root:
        raise Denied("Chỉ Super Admin được tạo tại đây.")
    result = service.mutate(body)
    publish(("directory",))
    return result


@router.post("/accounts/{uid}/promote")
def promote(uid: int, version: int, enrollment_version: int, service: Admin):
    result = service.promote_student(uid, version, enrollment_version)
    publish(("directory", "admin_access", "account", f"account-{uid}", f"profile-{uid}", "roster"))
    return result


@router.post("/accounts/{uid}")
def update(uid: int, body: Change, service: Admin):
    if not service.root:
        service.access("manage")
        service.db.rollback()
    result = service.mutate(body, uid)
    publish(("directory", "admin_access", "account", f"account-{uid}", f"profile-{uid}", "roster"))
    return result


@router.get("/settings")
def read_settings(service: Admin):
    config, _, row = service.access("root")
    return {"version": row.version if row else 0, "data": config}


@router.put("/settings")
def save_settings(body: SaveOptions, service: Admin):
    return service.save(body)


@router.get("/settings/defaults")
def defaults(service: Admin):
    service.access("root")
    return Options()


@router.get("/monitor")
def system(service: Admin, minutes: int = Query(60, ge=15, le=1440)):
    config, _, _ = service.access("root")
    return monitor(service.db, config, minutes)


@router.get("/monitor/stream")
def stream_system(request: Request, service: Admin,
                  credentials: Annotated[HTTPAuthorizationCredentials, Depends(security)],
                  factory: Annotated[sessionmaker, Depends(get_session_factory)],
                  minutes: int = Query(60, ge=15, le=1440)):
    config, _, _ = service.access("root")
    initial = monitor(service.db, config, minutes)
    baseline = host()

    def read(previous, refresh_history):
        # Recheck JWT expiry, role, account lock and revocation before each sample.
        # No request-scoped DB session survives the return of the route.
        identity = get_login_identity(request, credentials, factory)
        if identity.role != UserRole.ADMIN or identity.must_change_password:
            raise Denied("Không có quyền giám sát.")
        data = live_sample(previous)
        history = None
        if refresh_history:
            with factory() as db:
                history = monitor(db, options(db), minutes)
        return data, history

    async def events():
        previous = baseline
        yield "data: " + json.dumps(jsonable_encoder({"history": initial})) + "\n\n"
        tick = 0
        while True:
            await asyncio.sleep(1)
            tick += 1
            try:
                previous, history = await run_in_threadpool(read, previous, tick % 30 == 0)
            except (Denied, HTTPException):
                yield "data: revoked\n\n"
                return
            yield "data: " + json.dumps(jsonable_encoder({"sample": previous, "history": history})) + "\n\n"

    return event_stream(events())


@router.get("/journal")
def audit(service: Admin, start: date, end: date, actor: int | None = None, role: str = "", area: str = "", action: str = "",
          result: Literal["", "ok", "failed"] = "", query: str = Query("", max_length=120),
          page: int = Query(1, ge=1, le=10000000), size: int = Query(20, ge=1, le=500),
          through: Annotated[int | None, Query(gt=0)] = None):
    if start > end or end == date.max:
        raise HTTPException(422, "Khoảng ngày không hợp lệ.")
    return journal(service, start, end, role, area, action, result, query.strip(), page, size, actor, through)


@router.post("/journal/export", status_code=204)
def prepare_export(service: Admin, start: date, end: date, rows: int = Query(ge=1, le=50000)):
    if start > end or end == date.max:
        raise HTTPException(422, "Khoảng ngày không hợp lệ.")
    with service.db.begin():
        service.access("journal", write=True)
        service.log("Quản trị", "Yêu cầu xuất Excel", f"Nhật ký {start} – {end} ({rows} dòng theo trình duyệt)", {}, 204)
    return Response(status_code=204)
