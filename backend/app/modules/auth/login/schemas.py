from pydantic import BaseModel

from app.core.enums.user_role import UserRole


class LoginRequest(BaseModel):
    phone_number: str
    password: str
    # "Ghi nhớ đăng nhập": cấp thêm phiên dài (học sinh 7 ngày, giáo viên 12 giờ) trong cookie httpOnly.
    remember: bool = False

class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    must_change_password: bool
    role: UserRole

class UserResponse(BaseModel):
    id: int
    full_name: str
    phone_number: str
    role: UserRole
    must_change_password: bool
