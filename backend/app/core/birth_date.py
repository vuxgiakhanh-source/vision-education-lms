from datetime import date
from typing import Annotated

from pydantic import BeforeValidator

from app.core.clock import center_local_now


def validate_birth_date(value: date) -> date:
    if not date(1000, 1, 1) <= value <= center_local_now().date():
        raise ValueError("Ngày sinh không hợp lệ hoặc ở tương lai.")
    return value


def _parse_birth_date(value: object) -> date:
    if type(value) is date:
        return validate_birth_date(value)
    if not isinstance(value, str) or len(value) != 10 or value[4] != "-" or value[7] != "-":
        raise ValueError("Ngày sinh phải có dạng YYYY-MM-DD.")
    return validate_birth_date(date.fromisoformat(value))


BirthDate = Annotated[date, BeforeValidator(_parse_birth_date)]
