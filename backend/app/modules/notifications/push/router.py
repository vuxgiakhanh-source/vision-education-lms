from typing import Annotated

from app.core import clock
from app.core.dependencies import LoginIdentity, live_identity
from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.database.database import get_session_factory
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from .repository import PushRepository
from .schemas import PushConfig, PushDevice, PushEndpoint
from .service import public_key

router = APIRouter(prefix="/notifications/push")


async def push_recipient(identity: Annotated[LoginIdentity, Depends(live_identity)]) -> LoginIdentity:
    # Admin can manage this device without getting access to the teaching inbox.
    if identity.must_change_password or identity.role not in (UserRole.ADMIN, UserRole.STUDENT, *TEACHING_STAFF):
        raise HTTPException(403, "Không có quyền đăng ký thông báo.")
    return identity


PushRecipient = Annotated[LoginIdentity, Depends(push_recipient)]
SessionFactory = Annotated[sessionmaker[Session], Depends(get_session_factory)]


@router.get("", response_model=PushConfig)
async def config(_identity: PushRecipient):
    return PushConfig(public_key=public_key())


def _save(factory, identity: LoginIdentity, device: PushDevice):
    with factory() as db, db.begin():
        PushRepository(db).save(identity.user_id, identity.access_version, device.endpoint, device.keys.p256dh,
                                device.keys.auth, clock.center_local_now())


@router.put("", status_code=204)
async def save_device(device: PushDevice, identity: PushRecipient, factory: SessionFactory):
    await run_in_threadpool(_save, factory, identity, device)


def _remove(factory, uid, endpoint):
    with factory() as db, db.begin():
        PushRepository(db).remove(uid, endpoint)


@router.delete("", status_code=204)
async def remove_device(device: PushEndpoint, identity: PushRecipient, factory: SessionFactory):
    await run_in_threadpool(_remove, factory, identity.user_id, device.endpoint)
