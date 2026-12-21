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


class Charge(BaseModel):
    id: int
    student_id: int
    student: str
    amount: int
    paid: int


class Payment(BaseModel):
    amount: Money
    received_on: date
    method: Literal["cash", "transfer"]
    client_key: UUID


class CancelPayment(BaseModel):
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=250)]


class Receipt(BaseModel):
    id: str
    charge_id: int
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
