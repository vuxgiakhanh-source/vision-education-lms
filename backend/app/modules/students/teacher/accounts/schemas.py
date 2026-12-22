from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints


class StudentAccount(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    can_manage: bool = True
    full_name: str
    phone_number: str
    is_active: bool
    must_change_password: bool


class ChangeLoginPhone(BaseModel):
    expected_phone: str | None = None
    phone_number: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^0[0-9]{9}$")]


class SetStudentAccountActive(BaseModel):
    is_active: bool
