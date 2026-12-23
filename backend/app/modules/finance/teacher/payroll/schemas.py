from datetime import date
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints


class SalaryChange(BaseModel, extra="forbid"):
    starts_on: date
    amount: int = Field(gt=0, le=100_000_000, strict=True)
    version: int = Field(ge=0, strict=True)


class PersonalRate(BaseModel, extra="forbid"):
    starts_on: date
    ends_on: date | None = None
    amount: int | None = Field(gt=0, le=100_000_000, strict=True)
    version: int = Field(ge=0, strict=True)


class Payment(BaseModel, extra="forbid"):
    month: str = Field(pattern=r"^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$")
    total: int = Field(ge=0, strict=True)
    version: int = Field(ge=0, strict=True)
    undo: bool = Field(strict=True)


class ConfirmWork(BaseModel, extra="forbid"):
    version: int = Field(ge=0, strict=True)
    scheduled_id: int | None = Field(gt=0, strict=True)
    assistant_id: int | None = Field(gt=0, strict=True)
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]
