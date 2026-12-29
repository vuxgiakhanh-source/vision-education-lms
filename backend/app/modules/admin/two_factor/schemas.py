from pydantic import BaseModel, ConfigDict, Field


class TwoFactorStatus(BaseModel):
    enabled: bool
    recovery_left: int


class SetupRequest(BaseModel):
    # Không cắt khoảng trắng: mật khẩu phải khớp nguyên văn như lúc đăng nhập.
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=1, max_length=200)


class SetupResponse(BaseModel):
    secret: str
    uri: str
    qr: str


class ConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(max_length=32)


class ConfirmResponse(BaseModel):
    recovery_codes: list[str]
    access_token: str


class DisableRequest(SetupRequest):
    code: str = Field(max_length=32)
