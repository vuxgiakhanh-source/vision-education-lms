from collections import defaultdict
from datetime import date, timedelta

from app.models.tuition_adjustment import TuitionAdjustment

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.models.tuition import AttendanceCharge, TuitionCharge, TuitionRate, TuitionReceipt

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

    def _lessons(self, teacher, period, student_id=None):
        end = date(period.year + (period.month == 12), period.month % 12 + 1, 1)
        attended = self.repo.attended(period, end, student_id)
        if not attended:
            return {}
        rules = defaultdict(list)
        for r in self.repo.rates(teacher):
            rules[r.scope, r.target].append(r)
        result, seen = {}, set()
        for row in attended:
            uid = row.student_id
            if (uid, row.id) in seen:
                continue
            seen.add((uid, row.id))
            grade = row.source_grade or row.grade
            day = row.starts_at.date()
            base = rules["grade", grade]
            applicable = base + rules["student", uid] + rules["session", row.id]
            amount = lesson_price(applicable, grade, uid, row.id, day)
            item = result.setdefault(uid, dict(student=row.full_name, lessons=[], amount=0, missing=False))
            item["amount"] += amount or 0
            item["missing"] |= amount is None
            item["lessons"].append(dict(
                session_id=row.id, classroom=row.name, topic=row.topic,
                starts_at=clock.to_center_iso(row.starts_at), ends_at=clock.to_center_iso(row.ends_at),
                original_day=row.source_time.date() if row.source_time else None,
                original_class=row.source_class, amount=amount,
                special=amount != lesson_price(base, grade, uid, row.id, day)))
        return result

    def monthly_charges(self, teacher, period):
        # Read the same snapshot as receipts. Closing twice cannot add a second fee.
        entries = self._lessons(teacher, period)
        rows = []
        for stored in self.repo.charges(teacher, period):
            row = dict(stored)
            item = entries.pop(row["student_id"], None)
            row.update(lessons=item["lessons"] if item else [], missing=False)
            if row["automatic"]:
                row.update(amount=item["amount"] if item else 0, missing=bool(item and item["missing"]))
            rows.append(row)
        rows.extend(dict(id=None, student_id=uid, paid=0, automatic=True, **item)
                    for uid, item in entries.items())
        indexed = {row["student_id"]: row for row in rows}
        for event, name in self.repo.adjustments(teacher, period, self._previous(period)):
            row = indexed.setdefault(event.student_id, dict(
                id=None, student_id=event.student_id, student=name, amount=0, paid=0,
                automatic=True, lessons=[], missing=False))
            incoming = event.period != period
            field = "credit" if incoming else "outgoing"
            row[field] = row.get(field, 0) + event.amount
            row["paid"] += event.amount if incoming else -event.amount
        return sorted(indexed.values(), key=lambda r: (r["student"].casefold(), r["student_id"]))

    def ledger(self, teacher, period, received_period):
        period = self._period(period)
        received_period = self._period(received_period)
        month = received_period.month
        end = date(received_period.year + (month == 12), month % 12 + 1, 1)
        # Both reads use one snapshot. Release the connection before validating large reports.
        with self.repo.db.begin():
            charges = self.monthly_charges(teacher, period)
            receipts = list(self.repo.receipts(teacher, received_period, end))
            receipts.extend(dict(id=a.id, charge_id=None, student_id=a.student_id, student=name,
                                 period=a.period, received_on=a.occurred_on, kind=a.kind, amount=a.amount,
                                 method=a.method or "credit", cancelled_at=None, cancellation_reason=a.reason)
                            for a, name in self.repo.history(teacher, received_period, end))
            receipts.sort(key=lambda r: r["received_on"], reverse=True)
        return Ledger(
            charges=[Charge.model_validate(row) for row in charges],
            receipts=[Receipt.model_validate(row) for row in receipts],
        )

    def create_charge(self, teacher, period, request):
        period = self._period(period)
        try:
            with self.repo.db.begin():
                if not self.repo.lock_prices(teacher):
                    raise TuitionConflict("Tài khoản giáo viên đã thay đổi.")
                if self._lessons(teacher, period, request.student_id):
                    raise TuitionConflict("Học phí đã tính theo buổi học.")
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
            self._lock(teacher)
            charge = self._charge(teacher, charge_id)
            if self.repo.automatic(charge.id):
                raise TuitionConflict("Học phí được tính theo điểm danh.")
            if charge.amount == request.amount:
                return
            if charge.amount != request.previous_amount:
                raise TuitionConflict("Khoản phải thu đã thay đổi. Hãy tải lại.")
            if request.amount < self._net(teacher, charge.period, charge.student_id, charge):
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
                self._lock(teacher)
                automatic = charge_id is None
                if automatic:
                    period = self._period(request.period)
                    charge = self.repo.anchor(teacher, period, request.student_id)
                else:
                    charge = self._charge(teacher, charge_id)
                if charge and self.repo.automatic(charge.id) != automatic:
                    raise TuitionConflict("Nguồn học phí đã thay đổi. Tải lại sổ.")
                existing = self.repo.receipt(key)
                if existing is not None:
                    if charge and (existing.charge_id, existing.amount, existing.received_on, existing.method) == (
                        charge.id, request.amount, request.received_on, request.method
                    ):
                        if existing.cancelled_at is not None:
                            raise ReceiptCancelled()
                        return
                    raise TuitionConflict("Mã phiếu đã dùng cho khoản thu khác.")
                paid = self._net(teacher, period if automatic else charge.period,
                                 request.student_id if automatic else charge.student_id, charge)
                if automatic:
                    item = self._lessons(teacher, period, request.student_id).get(request.student_id)
                    if (not item or item["missing"] or item["amount"] != request.expected
                            or paid != request.previous_paid):
                        raise TuitionConflict("Điểm danh, đơn giá hoặc số đã thu đã thay đổi. Tải lại sổ.")
                    if charge is None:
                        charge = TuitionCharge(teacher_id=teacher, student_id=request.student_id,
                                               period=period, amount=item["amount"])
                        self.repo.db.add(charge)
                        self.repo.db.flush()
                        self.repo.db.add(AttendanceCharge(charge_id=charge.id))
                    expected = item["amount"]
                else:
                    expected = charge.amount
                if request.amount > expected - paid:
                    raise TuitionConflict("Số tiền vượt quá số còn thiếu. Hãy tải lại công nợ.")
                self.repo.db.add(TuitionReceipt(id=key, charge_id=charge.id, amount=request.amount,
                                                   received_on=request.received_on, method=request.method))
        except IntegrityError as error:
            raise TuitionConflict("Mã phiếu đã được sử dụng. Hãy kiểm tra lịch sử thu.") from error

    def cancel(self, teacher, charge_id, receipt_id, reason):
        with self.repo.db.begin():
            self._lock(teacher)
            charge = self._charge(teacher, charge_id)
            receipt = self.repo.receipt(receipt_id)
            if receipt is None or receipt.charge_id != charge_id:
                raise TuitionNotFound("Không tìm thấy phiếu thu.")
            if receipt.cancelled_at is None:
                if self._net(teacher, charge.period, charge.student_id, charge) < receipt.amount:
                    raise TuitionConflict("Tiền đã hoàn hoặc chuyển tháng. Không thể hủy phiếu này.")
                receipt.cancelled_at = clock.center_local_now()
                receipt.cancellation_reason = reason

    @staticmethod
    def _previous(period):
        return (period - timedelta(days=1)).replace(day=1)

    def _lock(self, teacher):
        # Lock before the first consistent read, even when no charge exists yet.
        if not self.repo.lock_prices(teacher):
            raise TuitionConflict("Tài khoản giáo viên đã thay đổi.")

    def _net(self, teacher, period, uid, charge):
        paid = self.repo.paid(charge.id) if charge else 0
        for event, _ in self.repo.adjustments(teacher, period, self._previous(period), uid):
            paid += event.amount if event.period != period else -event.amount
        return paid

    def _balance(self, teacher, period, uid, charge, expected, previous_paid):
        amount = 0
        if charge and not self.repo.automatic(charge.id):
            amount = charge.amount
        else:
            item = self._lessons(teacher, period, uid).get(uid)
            if item and item["missing"]:
                raise TuitionConflict("Chưa đủ đơn giá để điều chỉnh.")
            if item:
                amount = item["amount"]
        paid = self._net(teacher, period, uid, charge)
        if (amount, paid) != (expected, previous_paid):
            raise TuitionConflict("Học phí hoặc số đã thu đã thay đổi. Mở lại để kiểm tra.")
        return paid - amount

    def adjust(self, teacher, req):
        period = self._period(req.period)
        now = clock.center_local_now()
        if req.kind == "refund":
            if (not req.reason or not req.method or not req.occurred_on
                    or not date(2000, 1, 1) <= req.occurred_on <= min(now.date(), date(2100, 12, 31))):
                raise InvalidTuition("Kiểm tra ngày hoàn, hình thức và lý do.")
        elif period == date(2100, 12, 1) or req.method or req.reason or req.occurred_on:
            raise InvalidTuition("Không thể chuyển dư với thông tin này.")
        fields = dict(teacher_id=teacher, period=period, student_id=req.student_id,
                      amount=req.amount, kind=req.kind, reason=req.reason, method=req.method)
        if req.occurred_on:
            fields["occurred_on"] = req.occurred_on
        key = str(req.client_key)
        try:
            with self.repo.db.begin():
                self._lock(teacher)
                old = self.repo.db.get(TuitionAdjustment, key)
                if old:
                    if all(getattr(old, k) == v for k, v in fields.items()):
                        return
                    raise TuitionConflict("Mã xử lý đã được sử dụng.")
                charge = self.repo.anchor(teacher, period, req.student_id)
                excess = self._balance(teacher, period, req.student_id, charge, req.expected, req.previous_paid)
                if req.amount > excess:
                    raise TuitionConflict("Số tiền vượt quá số dư.")
                fields.setdefault("occurred_on", now.date())
                self.repo.db.add(TuitionAdjustment(id=key, created_at=now, **fields))
        except IntegrityError as error:
            raise TuitionConflict("Mã xử lý đã được sử dụng.") from error

    def correct(self, teacher, charge_id, receipt_id, req):
        period = self._period(req.period)
        now = clock.center_local_now()
        if not date(2000, 1, 1) <= req.received_on <= min(now.date(), date(2100, 12, 31)):
            raise InvalidTuition("Ngày nhận tiền không hợp lệ.")
        key = str(req.client_key)
        terms = req.amount, req.received_on, req.method
        try:
            with self.repo.db.begin():
                self._lock(teacher)
                source = self._charge(teacher, charge_id)
                old = self.repo.receipt(receipt_id)
                if not old or old.charge_id != source.id:
                    raise TuitionNotFound("Không tìm thấy phiếu thu.")
                target = self.repo.anchor(teacher, period, req.student_id)
                same = target is source
                prior = self.repo.receipt(key)
                if prior:
                    if (target and prior.charge_id == target.id and prior.replaces_id == old.id
                            and not prior.cancelled_at and old.cancellation_reason == req.reason
                            and (prior.amount, prior.received_on, prior.method) == terms):
                        return
                    raise TuitionConflict("Mã phiếu đã sử dụng.")
                if old.cancelled_at:
                    raise TuitionConflict("Phiếu đã hủy hoặc đã sửa.")
                if same and terms == (old.amount, old.received_on, old.method):
                    raise InvalidTuition("Thông tin phiếu chưa thay đổi.")
                self._balance(teacher, source.period, source.student_id, source,
                              req.source_expected, req.source_paid)
                self._balance(teacher, period, req.student_id, target, req.expected, req.previous_paid)
                if req.source_paid - old.amount + (req.amount if same else 0) < 0:
                    raise TuitionConflict("Tiền đã hoàn hoặc chuyển tháng. Không thể sửa như vậy.")
                if target is None:
                    target = TuitionCharge(teacher_id=teacher, student_id=req.student_id,
                                           period=period, amount=req.expected)
                    self.repo.db.add(target)
                    self.repo.db.flush()
                    self.repo.db.add(AttendanceCharge(charge_id=target.id))
                old.cancelled_at, old.cancellation_reason = now, req.reason
                self.repo.db.add(TuitionReceipt(id=key, replaces_id=old.id, charge_id=target.id,
                                                amount=req.amount, received_on=req.received_on, method=req.method))
        except IntegrityError as error:
            raise TuitionConflict("Phiếu đã thay đổi. Hãy kiểm tra lịch sử.") from error

    def prices(self, teacher):
        with self.repo.db.begin():
            rows = self.repo.rates(teacher)
            return {
                "revision": sum(r.version for r in rows),
                "rates": [dict(id=r.id, scope=r.scope, target=r.target, kind=r.kind, value=r.value,
                               starts_on=r.starts_on, ends_on=r.ends_on) for r in rows],
                "students": [dict(id=s.id, name=s.name, grade=s.grade, active=s.withdrawn_at is None)
                             for s in self.repo.rate_students()],
                "sessions": [dict(id=s.id, name=s.name, grade=s.grade, week=s.teaching_week,
                                  day=s.starts_at.date(), time=s.starts_at.strftime("%H:%M"),
                                  active=s.status == "scheduled") for s in self.repo.rate_sessions()],
            }

    def save_rate(self, teacher, data):
        if not 2000 <= data.starts_on.year <= 2100 or (
            data.ends_on and (data.ends_on < data.starts_on or data.ends_on.year > 2100)
        ):
            raise InvalidTuition("Kiểm tra ngày áp dụng và ngày kết thúc.")
        if data.kind == "discount" and not data.value:
            raise InvalidTuition("Số tiền giảm phải lớn hơn 0.")
        if data.scope == "grade" and (data.target not in (10, 11, 12) or data.kind != "fixed"
                                      or data.ends_on or not data.value):
            raise InvalidTuition("Chọn khối 10, 11 hoặc 12 và nhập đơn giá lớn hơn 0.")
        try:
            with self.repo.db.begin():
                # Serialize even the first insertion, when no rate exists yet.
                if not self.repo.lock_prices(teacher):
                    raise TuitionConflict("Tài khoản giáo viên đã thay đổi.")
                if data.scope == "student":
                    students = self.repo.rate_students(data.target)
                    if not students or students[0].withdrawn_at:
                        raise TuitionConflict("Học sinh không còn trong danh sách đang học.")
                if data.scope == "session":
                    sessions = self.repo.rate_sessions(data.target)
                    if not sessions or sessions[0].status != "scheduled" or (
                        data.starts_on != sessions[0].starts_at.date() or data.ends_on != data.starts_on
                    ):
                        raise TuitionConflict("Buổi học đã thay đổi. Hãy chọn lại buổi.")
                rows = self.repo.rates(teacher)
                if sum(r.version for r in rows) != data.revision:
                    raise TuitionConflict("Đơn giá đã thay đổi. Đóng và mở lại để kiểm tra.")
                same = [r for r in rows if (r.scope, r.target) == (data.scope, data.target)]
                row = next((r for r in same if r.id == data.id), None)
                if data.id and not row:
                    raise TuitionConflict("Không thể đổi đối tượng của mức học phí đã lưu.")
                for old in same:
                    if old is row:
                        continue
                    if data.scope == "grade":
                        if old.starts_on == data.starts_on:
                            raise TuitionConflict("Ngày này đã có đơn giá. Hãy sửa mức đã lưu.")
                    elif data.scope == "session" or (old.starts_on <= (data.ends_on or date.max)
                                                     and data.starts_on <= (old.ends_on or date.max)):
                        raise TuitionConflict("Đã có học phí riêng trong thời gian này. Hãy sửa mức đã lưu.")
                if row is None:
                    row = TuitionRate(teacher_id=teacher, scope=data.scope, target=data.target, version=0)
                    self.repo.db.add(row)
                row.starts_on, row.ends_on = data.starts_on, data.ends_on
                row.kind, row.value = data.kind, data.value
                row.version += 1
        except IntegrityError as error:
            raise TuitionConflict("Đơn giá đã thay đổi. Hãy tải lại.") from error


def lesson_price(rates, grade, student_id, session_id, day):
    # Session-specific terms follow a rescheduled session. Never stack discounts.
    base = max((r for r in rates if r.scope == "grade" and r.target == grade and r.starts_on <= day),
               key=lambda r: r.starts_on, default=None)
    if base is None:
        return None
    price = base.value
    for r in rates:
        if r.scope == "student":
            if r.target != student_id or day < r.starts_on or (r.ends_on and day > r.ends_on):
                continue
        elif r.scope != "session" or r.target != session_id:
            continue
        if r.kind == "percent":
            candidate = (base.value * (100 - r.value) + 50) // 100
        elif r.kind == "discount":
            candidate = max(0, base.value - r.value)
        else:
            candidate = r.value
        price = min(price, candidate)
    return price
