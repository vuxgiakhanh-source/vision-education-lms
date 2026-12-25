from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from starlette.concurrency import run_in_threadpool

from app.core.changes import publish
from app.core.dependencies import live_identity
from app.core.enums.user_role import UserRole
from app.core.realtime import read_for_user
from app.core.responses import private_json
from app.database.database import get_session_factory

from .repository import NotificationRepository
from .schemas import History, ReadRequest
from .service import NotificationService

router = APIRouter(prefix="/notifications")


async def recipient(identity=Depends(live_identity)):
    if identity.must_change_password or identity.role not in (UserRole.TEACHER, UserRole.TEACHING_ASSISTANT, UserRole.STUDENT):
        raise HTTPException(403, "Không có quyền xem thông báo.")
    return identity.user_id


def _histories(factory, uids, before, unread_only=False):
    with factory() as db:
        return NotificationService(NotificationRepository(db)).histories(uids, before, unread_only)


@router.get("", response_model=History)
async def history(request: Request, uid: int = Depends(recipient), factory=Depends(get_session_factory),
                  before: int | None = Query(None, gt=0, le=2147483647), unread_only: bool = False) -> Response:
    result = await read_for_user(factory, _histories, uid, before, unread_only)
    return private_json(request, result, compress_from=768)


def _mark_read(factory, uid, ids, up_to):
    with factory() as db, db.begin():
        repo = NotificationRepository(db)
        changed = repo.mark_read(uid, ids) if ids else repo.mark_all_read(uid, up_to)
    if changed:
        publish((f"notices-{uid}",))


@router.put("/read", status_code=204)
async def mark_read(request: ReadRequest, uid: int = Depends(recipient), factory=Depends(get_session_factory)):
    await run_in_threadpool(_mark_read, factory, uid, request.ids, request.up_to)
