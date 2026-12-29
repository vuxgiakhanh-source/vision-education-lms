from pydantic import BaseModel, Field

from app.core.enums.user_role import UserRole


class LoginRequest(BaseModel):
    phone_number: str
    password: str
    # "Ghi nhớ đăng nhập": cấp thêm phiên dài (học sinh 7 ngày, giáo viên 12 giờ) trong cookie httpOnly.
    remember: bool = False
    # Mã ứng dụng xác thực hoặc mã khôi phục, chỉ dùng khi admin đã bật xác thực hai lớp.
    otp: str | None = Field(default=None, max_length=32)

class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    must_change_password: bool
    role: UserRole
