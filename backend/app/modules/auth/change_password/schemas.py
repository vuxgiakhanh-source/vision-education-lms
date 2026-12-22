from pydantic import BaseModel


class ChangePasswordRequest(BaseModel):
    new_password: str
    current_password: str | None = None


class ChangePasswordResponse(BaseModel):
    message: str
    access_token: str