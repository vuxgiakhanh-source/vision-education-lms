from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, Field, StringConstraints

Money = Annotated[int, Field(strict=True, gt=0, le=100_000_000)]


class CreateCharge(BaseModel):
    student_id: int = Field(gt=0)
    amount: Money


class UpdateCharge(BaseModel):
    amount: Money
    previous_amount: Money


class LessonFee(BaseModel):
    session_id: int
    starts_at: datetime
    ends_at: datetime
    classroom: str
    topic: str
    original_day: date | None
    original_class: str | None
    amount: int | None
    special: bool


class Charge(BaseModel):
    id: int | None
    automatic: bool
    lessons: list[LessonFee]
    missing: bool
    student_id: int
    student: str
    amount: int
    paid: int
    credit: int = 0
    outgoing: int = 0


class Payment(BaseModel):
    amount: Money
    received_on: date
    method: Literal["cash", "transfer"]
    client_key: UUID


class AttendancePayment(Payment):
    student_id: int = Field(gt=0)
    period: date
    expected: Money
    previous_paid: int = Field(ge=0, strict=True)


class CancelPayment(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]


class Correction(AttendancePayment, CancelPayment):
    source_paid: int = Field(ge=0)
    source_expected: int = Field(ge=0)


class Adjustment(BaseModel, extra="forbid"):
    student_id: int = Field(gt=0)
    period: date
    expected: int = Field(ge=0, strict=True)
    previous_paid: int = Field(ge=0, strict=True)
    client_key: UUID
    kind: Literal["carry", "refund"]
    amount: Money
    occurred_on: date | None = None
    method: Literal["cash", "transfer"] | None = None
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)] | None = None


class Receipt(BaseModel):
    kind: str = "payment"
    replaces_id: str | None = None
    replacement_id: str | None = None
    id: str
    charge_id: int | None
    student_id: int
    student: str
    amount: int
    period: date
    received_on: date
    method: str
    cancelled_at: datetime | None
    cancellation_reason: str | None


class Ledger(BaseModel):
    charges: list[Charge]
    receipts: list[Receipt]


class RateRequest(BaseModel, extra="forbid"):
    revision: int = Field(ge=0, strict=True)
    id: int | None = Field(default=None, gt=0, strict=True)
    scope: Literal["grade", "student", "session"]
    target: int = Field(gt=0, le=2147483647, strict=True)
    kind: Literal["fixed", "discount"]
    value: int = Field(ge=0, le=100_000_000, strict=True)
    starts_on: date
    ends_on: date | None = None
