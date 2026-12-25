from fastapi import APIRouter, Depends
from starlette.concurrency import run_in_threadpool

from app.core import clock
from app.core.dependencies import LoginIdentity, live_identity
from app.database.database import get_session_factory

from ..router import recipient
from .repository import PushRepository
from .schemas import PushConfig, PushDevice, PushEndpoint
from .service import public_key

router = APIRouter(prefix="/notifications/push")


@router.get("", response_model=PushConfig)
async def config(_uid: int = Depends(recipient)):
    return PushConfig(public_key=public_key())


def _save(factory, identity: LoginIdentity, device: PushDevice):
    with factory() as db, db.begin():
        PushRepository(db).save(identity.user_id, identity.access_version, device.endpoint, device.keys.p256dh,
                                device.keys.auth, clock.center_local_now())


@router.put("", status_code=204)
async def save_device(device: PushDevice, uid: int = Depends(recipient),
                      identity: LoginIdentity = Depends(live_identity), factory=Depends(get_session_factory)):
    await run_in_threadpool(_save, factory, identity, device)


def _remove(factory, uid, endpoint):
    with factory() as db, db.begin():
        PushRepository(db).remove(uid, endpoint)


@router.delete("", status_code=204)
async def remove_device(device: PushEndpoint, uid: int = Depends(recipient), factory=Depends(get_session_factory)):
    await run_in_threadpool(_remove, factory, uid, device.endpoint)
