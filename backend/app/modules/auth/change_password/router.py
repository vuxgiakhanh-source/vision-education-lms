from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status

from app.core.dependencies import (
    ACCOUNT_LOCKED_DETAIL,
    LoginIdentity,
    get_login_identity,
)
from app.core.request_limits import AttemptBudget
from app.core.security import InvalidPasswordError
from app.modules.auth.session.router import set_refresh_cookie

from .exceptions import (
    EmptyNewPasswordException,
    IncorrectCurrentPasswordError,
    LoginVersionChanged,
    PasswordUnchangedException,
    UserLockedException,
    UserNotFoundException,
)
from .schemas import ChangePasswordRequest
from .service import ChangePasswordService, get_change_password_service

change_password_router = APIRouter()
# Mỗi lượt băm mật khẩu 1-3 lần. Không giới hạn thì một tài khoản đủ làm cả máy chủ chậm, và mật khẩu hiện tại bị dò.
_attempts = AttemptBudget(10, 60)

@change_password_router.put("/change-password")
def change_password(
    change_password_request: ChangePasswordRequest,
    response: Response,
    identity: LoginIdentity = Depends(get_login_identity),
    change_password_service: ChangePasswordService = Depends(get_change_password_service),
    lms_refresh: Annotated[str | None, Cookie()] = None,
):
    wait = _attempts.spend(identity.user_id)
    if wait:
        raise HTTPException(429, f"Bạn đã thử đổi mật khẩu quá nhiều lần. Thử lại sau {wait} giây.",
                            headers={"Retry-After": str(wait)})
    try:
        result, session = change_password_service.change_password(
            change_password_request, identity.user_id, lms_refresh, access_version=identity.access_version,
        )
        response.headers["Cache-Control"] = "no-store"
        if session is not None:
            set_refresh_cookie(response, session)
        return result
    except LoginVersionChanged as exc:
        raise HTTPException(status_code=401, detail="Phiên đăng nhập không còn hiệu lực.") from exc
    except EmptyNewPasswordException:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới không được để trống :)"
        )
    except IncorrectCurrentPasswordError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Mật khẩu hiện tại không đúng hoặc chưa được nhập.")
    except PasswordUnchangedException:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Mật khẩu mới trùng với mật khẩu cũ"
        )
    except InvalidPasswordError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except UserNotFoundException:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tài khoản không tồn tại",
        )
    except UserLockedException:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=ACCOUNT_LOCKED_DETAIL,
        )

