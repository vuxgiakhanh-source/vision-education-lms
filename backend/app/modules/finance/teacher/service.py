from datetime import date

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.models.tuition import TuitionCharge, TuitionReceipt

from .exceptions import InvalidTuition, ReceiptCancelled, TuitionConflict, TuitionNotFound
from .repository import TuitionRepository
from .schemas import Charge, Ledger, Receipt


class TuitionService:
    def __init__(self, repo: TuitionRepository):
        self.repo = repo

    @staticmethod
    def _period(period: date) -> date:
        if period.day != 1 or not 2000 <= period.year <= 2100:
            raise InvalidTuition("Kỳ học phí phải là ngày đầu tháng trong khoảng 2000–2100.")
        return period

    def ledger(self, teacher, period, received_period):
        period = self._period(period)
        received_period = self._period(received_period)
        month = received_period.month
        end = date(received_period.year + (month == 12), month % 12 + 1, 1)
        # Both reads use one snapshot. Release the connection before validating large reports.
        with self.repo.db.begin():
            charges = self.repo.charges(teacher, period)
            receipts = self.repo.receipts(teacher, received_period, end)
        return Ledger(
            charges=[Charge.model_validate(row) for row in charges],
            receipts=[Receipt.model_validate(row) for row in receipts],
        )

    def create_charge(self, teacher, period, request):
        period = self._period(period)
        try:
            with self.repo.db.begin():
                if not self.repo.student_exists(request.student_id):
                    raise TuitionNotFound("Không tìm thấy học sinh.")
                self.repo.db.add(TuitionCharge(teacher_id=teacher, student_id=request.student_id,
                                              amount=request.amount, period=period))
        except IntegrityError as error:
            raise TuitionConflict("Học sinh đã có khoản phải thu trong kỳ này.") from error

    def _charge(self, teacher, charge_id):
        charge = self.repo.charge(teacher, charge_id)
        if charge is None:
            raise TuitionNotFound("Không tìm thấy khoản phải thu.")
        return charge

    def update_charge(self, teacher, charge_id, request):
        with self.repo.db.begin():
            charge = self._charge(teacher, charge_id)
            if charge.amount == request.amount:
                return
            if charge.amount != request.previous_amount:
                raise TuitionConflict("Khoản phải thu đã thay đổi. Hãy tải lại.")
            if request.amount < self.repo.paid(charge_id):
                raise TuitionConflict("Khoản phải thu không được thấp hơn số đã thu.")
            charge.amount = request.amount

    def pay(self, teacher, charge_id, request):
        if not 2000 <= request.received_on.year <= 2100:
            raise InvalidTuition("Ngày nhận tiền phải trong khoảng 2000–2100.")
        if request.received_on > clock.center_local_now().date():
            raise InvalidTuition("Ngày nhận tiền không được ở tương lai.")
        key = str(request.client_key)
        try:
            with self.repo.db.begin():
                charge = self._charge(teacher, charge_id)
                existing = self.repo.receipt(key)
                if existing is not None:
                    if (existing.charge_id, existing.amount, existing.received_on, existing.method) == (
                        charge.id, request.amount, request.received_on, request.method
                    ):
                        if existing.cancelled_at is not None:
                            raise ReceiptCancelled()
                        return
                    raise TuitionConflict("Mã phiếu đã dùng cho khoản thu khác.")
                if request.amount > charge.amount - self.repo.paid(charge_id):
                    raise TuitionConflict("Số tiền vượt quá số còn thiếu. Hãy tải lại công nợ.")
                self.repo.db.add(TuitionReceipt(id=key, charge_id=charge.id, amount=request.amount,
                                                   received_on=request.received_on, method=request.method))
        except IntegrityError as error:
            raise TuitionConflict("Mã phiếu đã được sử dụng. Hãy kiểm tra lịch sử thu.") from error

    def cancel(self, teacher, charge_id, receipt_id, reason):
        with self.repo.db.begin():
            self._charge(teacher, charge_id)
            receipt = self.repo.receipt(receipt_id)
            if receipt is None or receipt.charge_id != charge_id:
                raise TuitionNotFound("Không tìm thấy phiếu thu.")
            if receipt.cancelled_at is None:
                receipt.cancelled_at = clock.center_local_now()
                receipt.cancellation_reason = reason
