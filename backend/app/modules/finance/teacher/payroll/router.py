from typing import Annotated

from fastapi import APIRouter, Depends, Path, Query, Response

from app.core.dependencies import require_finance_access
from app.core.http_errors import mapped_error_route
from app.database.database import DbSession

from ..exceptions import InvalidTuition, TuitionConflict, TuitionNotFound
from .repository import PayrollRepository
from .schemas import ConfirmWork, Payment, PersonalRate, SalaryChange
from .service import PayrollService


def service(db: DbSession, response: Response):
    response.headers["Cache-Control"] = "private, no-store"
    return PayrollService(PayrollRepository(db))


router = APIRouter(prefix="/teacher/finance/payroll", route_class=mapped_error_route({
    TuitionNotFound: 404, TuitionConflict: 409, InvalidTuition: 422,
}))
Teacher = Annotated[int, Depends(require_finance_access)]
Service = Annotated[PayrollService, Depends(service)]


@router.get("")
def payroll(teacher: Teacher, svc: Service,
            month: Annotated[str, Query(pattern=r"^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$")]):
    return svc.monthly(teacher, month)


@router.put("/rate", status_code=204)
def salary_rate(teacher: Teacher, svc: Service, data: SalaryChange):
    svc.set_rate(teacher, data)


@router.put("/assistants/{uid}/rate", status_code=204)
def personal_rate(teacher: Teacher, svc: Service, uid: Annotated[int, Path(gt=0)], data: PersonalRate):
    svc.set_personal_rate(teacher, uid, data)


@router.put("/assistants/{uid}/payment", status_code=204)
def payment(teacher: Teacher, svc: Service, uid: Annotated[int, Path(gt=0)], data: Payment):
    svc.payment(teacher, uid, data)


@router.put("/sessions/{sid}", status_code=204)
def confirm_work(teacher: Teacher, svc: Service, sid: Annotated[int, Path(gt=0)], data: ConfirmWork):
    svc.confirm(teacher, sid, data)
