from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Path, Response

from app.core.dependencies import require_finance_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from .exceptions import InvalidTuition, TuitionConflict, TuitionNotFound
from .repository import TuitionRepository
from .schemas import Adjustment, AttendancePayment, CancelPayment, Correction, Ledger, RateRequest
from .service import TuitionService

router = APIRouter(prefix="/teacher/finance", route_class=mapped_error_route({
    TuitionNotFound: 404, TuitionConflict: 409, InvalidTuition: 422,
}))
Teacher = Annotated[int, Depends(require_finance_access)]
ChargeId = Annotated[int, Path(gt=0)]


def get_service(db: DbSession):
    return TuitionService(TuitionRepository(db))


Service = Annotated[TuitionService, Depends(get_service)]


@router.get("")
def ledger(period: date, received_period: date, teacher: Teacher, service: Service, response: Response) -> Ledger:
    response.headers["Cache-Control"] = "private, no-store"
    return service.ledger(teacher, period, received_period)


@router.post("/attendance/receipts", status_code=204)
def pay_attendance(request: AttendancePayment, teacher: Teacher, service: Service) -> None:
    service.pay(teacher, request)


@router.put("/charges/{charge_id}/receipts/{receipt_id}/cancel", status_code=204)
def cancel(charge_id: ChargeId, receipt_id: UUID, request: CancelPayment, teacher: Teacher, service: Service) -> None:
    service.cancel(teacher, charge_id, str(receipt_id), request.reason)


@router.post("/adjustments", status_code=204)
def adjust(request: Adjustment, teacher: Teacher, service: Service) -> None:
    service.adjust(teacher, request)


@router.post("/charges/{charge_id}/receipts/{receipt_id}/correct", status_code=204)
def correct(charge_id: ChargeId, receipt_id: UUID, request: Correction, teacher: Teacher, service: Service) -> None:
    service.correct(teacher, charge_id, str(receipt_id), request)


@router.get("/rates")
def prices(teacher: Teacher, service: Service, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    return service.prices(teacher)


@router.put("/rates", status_code=204)
def save_rate(teacher: Teacher, service: Service, request: RateRequest) -> None:
    service.save_rate(teacher, request)
