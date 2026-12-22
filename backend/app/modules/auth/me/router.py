from fastapi import APIRouter, Depends, HTTPException, Response

from app.core.dependencies import ACCOUNT_LOCKED_DETAIL, get_current_user_id

from .exceptions import UserLockedException, UserNotFoundException
from .service import MeService, get_me_service

me_router = APIRouter()

@me_router.get("/me")
def get_me(response: Response, user_id: int = Depends(get_current_user_id),
            me_service: MeService = Depends(get_me_service)
):
    response.headers["Cache-Control"] = "no-store"
    try:
        return me_service.get_me_response(user_id)
    except UserNotFoundException:
        raise HTTPException(
            status_code=401,
            detail="Tài khoản không tồn tại trong hệ thống"
        )
    except UserLockedException:
        raise HTTPException(
            status_code=403,
            detail=ACCOUNT_LOCKED_DETAIL,
        )
