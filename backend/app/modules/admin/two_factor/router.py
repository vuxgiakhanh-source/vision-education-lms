from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, Request, Response

from app.core.http_errors import mapped_error_route
from app.database.database import DbSession
from app.modules.admin.exceptions import Denied
from app.modules.admin.router import Identity, private, require_admin
from app.modules.auth.login.service import create_login_response
from app.modules.auth.session.router import set_refresh_cookie

from .exceptions import SecondFactorRejected, TwoFactorConflict, WrongPassword
from .repository import TwoFactorRepository
from .schemas import (
    ConfirmRequest,
    ConfirmResponse,
    DisableRequest,
    SetupRequest,
    SetupResponse,
    TwoFactorStatus,
)
from .service import TwoFactorService

# Mã sai trả 400, không phải 401: 401 làm giao diện tưởng hết phiên và đưa về trang đăng nhập.
router = APIRouter(
    prefix="/admin/two-factor", dependencies=[Depends(private), Depends(require_admin)],
    route_class=mapped_error_route({Denied: 403, TwoFactorConflict: 409, WrongPassword: 400, SecondFactorRejected: 400}),
)


def get_service(request: Request, db: DbSession) -> TwoFactorService:
    return TwoFactorService(TwoFactorRepository(db), request.client.host if request.client else None)


Service = Annotated[TwoFactorService, Depends(get_service)]


@router.get("")
def read_status(identity: Identity, service: Service) -> TwoFactorStatus:
    return service.status(identity.user_id)


@router.post("/setup")
def setup(body: SetupRequest, identity: Identity, service: Service) -> SetupResponse:
    return service.setup(identity.user_id, body.password)


@router.post("/confirm")
def confirm(body: ConfirmRequest, identity: Identity, service: Service, response: Response,
            lms_refresh: Annotated[str | None, Cookie()] = None) -> ConfirmResponse:
    codes, user, session = service.confirm(identity.user_id, identity.access_version, body.code, lms_refresh)
    if session is not None:
        set_refresh_cookie(response, session)
    return ConfirmResponse(recovery_codes=codes, access_token=create_login_response(user).access_token)


@router.post("/disable", status_code=204)
def disable(body: DisableRequest, identity: Identity, service: Service) -> None:
    service.disable(identity.user_id, body.password, body.code)
