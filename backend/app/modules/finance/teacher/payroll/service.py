from bisect import bisect_right

from app.core import clock
from app.core.activity import record
from app.core.enums.user_role import UserRole
from app.models.payroll import AssistantRate, SalaryPayment, SalaryRate, WorkDecision
from app.modules.schedule.teacher.shift_transfers.service import credited_owner, month_bounds

from ..exceptions import InvalidTuition, TuitionConflict, TuitionNotFound
from .repository import PayrollRepository


class PayrollService:
    def __init__(self, repo: PayrollRepository):
        self.repo = repo

    def _staff(self, teacher, lock=False):
        people = self.repo.staff(teacher, lock)
        actor = people.pop(teacher, None)
        if not actor or actor.role != UserRole.TEACHER or not actor.is_active:
            raise TuitionConflict("Tài khoản giáo viên đã thay đổi.")
        return people

    def monthly(self, teacher, month):
        with self.repo.db.begin():
            return self._report(self._staff(teacher), month)

    def _report(self, people, month):
        now = clock.center_local_now()
        start, end = month_bounds(now, month)
        rates = self.repo.rates()
        days = [r.starts_on for r in rates]
        rows = self.repo.shifts.work_month(start, end)
        result = {uid: dict(id=uid, name=p.full_name, active=p.is_active, version=p.access_version,
                            rates=[], count=0, amount=0, missing_rates=0, lessons=[]) for uid, p in people.items()}
        for rate in self.repo.personal_rates():
            if rate.assistant_id in result:
                result[rate.assistant_id]["rates"].append(dict(
                    starts_on=rate.starts_on, ends_on=rate.ends_on, amount=rate.amount, version=rate.version))
        payments = self.repo.payments(month)
        for uid, person in result.items():
            payment = payments.get(uid)
            person.update(paid=payment.paid if payment else 0, payment_version=payment.version if payment else 0)
        pending, excluded = [], []
        for row in rows:
            if row.ends_at > now:
                continue
            day = row.starts_at.date()
            index = bisect_right(days, day) - 1
            rate = rates[index] if index >= 0 else None
            uid = credited_owner(row)
            item = dict(session_id=row.id, class_id=row.class_id, name=row.name,
                        starts_at=clock.to_center_iso(row.starts_at), ends_at=clock.to_center_iso(row.ends_at),
                        scheduled_id=row.owner, assistant_id=uid, kind=row.kind or "primary",
                        version=row.version or 0, reason=row.reason)
            if row.version and uid is None:
                excluded.append(item)
            elif uid not in result:
                item["issue"] = "locked" if row.locked else "unassigned"
                pending.append(item)
            else:
                if uid != row.owner:
                    item["kind"] = "cover"
                total = result[uid]
                total["count"] += 1
                # A new effective date supersedes earlier personal rates, even after expiry.
                override = next((r for r in reversed(total["rates"]) if r["starts_on"] <= day), None)
                personal = bool(override and override["amount"] and
                                (not override["ends_on"] or day <= override["ends_on"]))
                item["personal"] = personal
                item["common"] = rate.amount if rate else None
                item["amount"] = override["amount"] if personal else item["common"]
                item["rate_from"] = override["starts_on"] if personal else rate.starts_on if rate else None
                total["lessons"].append(item)
                if item["amount"]:
                    total["amount"] += item["amount"]
                else:
                    total["missing_rates"] += 1
        # Người dùng chốt 24/12: trợ giảng bị khóa vẫn hiện trong tháng bị khóa, từ tháng sau thì ẩn.
        # Claude chọn: tháng sau còn công hoặc tiền đã trả thì vẫn hiện để không mất số liệu.
        locked = self.repo.locked_since()
        for uid, person in list(result.items()):
            since = locked.get(uid)
            if (not person["active"] and since is not None and since < start
                    and not person["lessons"] and not person["paid"]):
                del result[uid]
        return dict(month=month, assistants=list(result.values()), pending=pending, excluded=excluded,
                    rates=[dict(starts_on=r.starts_on, amount=r.amount, version=r.version) for r in rates],
                    completed=sum(r["count"] for r in result.values()),
                    subtotal=sum(r["amount"] for r in result.values()),
                    ready=not pending and not any(r["missing_rates"] for r in result.values()))

    def set_personal_rate(self, teacher, uid, data):
        if not 2000 <= data.starts_on.year <= 2100 or (data.ends_on and (
                data.amount is None or data.ends_on < data.starts_on or data.ends_on.year > 2100)):
            raise InvalidTuition("Khoảng ngày áp dụng không hợp lệ.")
        with self.repo.db.begin():
            if uid not in self._staff(teacher, lock=True):
                raise InvalidTuition("Hãy chọn trợ giảng.")
            rate = self.repo.personal_rate(uid, data.starts_on)
            if rate and rate.version == data.version + 1 and (rate.amount, rate.ends_on) == (data.amount, data.ends_on):
                return  # Gửi lại đúng yêu cầu vừa lưu.
            if data.version != (rate.version if rate else 0):
                raise TuitionConflict("Mức riêng đã thay đổi. Hãy tải lại.")
            if not rate:
                rate = AssistantRate(assistant_id=uid, starts_on=data.starts_on)
                self.repo.db.add(rate)
            before = [rate.amount, str(rate.ends_on or "")]
            rate.amount, rate.ends_on, rate.version = data.amount, data.ends_on, data.version + 1
            record(self.repo.db, teacher, "teacher", "Tài chính", "Lương riêng",
                   f"#{uid} · {data.starts_on}", 204, None,
                   {"Mức và hạn": [before, [data.amount, str(data.ends_on or "")]]})

    def payment(self, teacher, uid, data):
        with self.repo.db.begin():
            people = self._staff(teacher, lock=True)
            if uid not in people:
                raise InvalidTuition("Hãy chọn trợ giảng.")
            payment = self.repo.payment(uid, data.month)
            if payment and payment.version == data.version + 1 and payment.paid == (0 if data.undo else data.total):
                return  # Gửi lại đúng yêu cầu vừa lưu.
            report = self._report(people, data.month)
            person = next((p for p in report["assistants"] if p["id"] == uid), None)
            if person is None:
                raise InvalidTuition("Trợ giảng đã khóa từ tháng trước, không có lương tháng này.")
            before = person["paid"]
            if data.version != person["payment_version"] or data.total != person["amount"]:
                raise TuitionConflict("Bảng lương đã thay đổi. Hãy tải lại.")
            # Trả dư (công bị bỏ sau khi đã trả): cho ghi về đúng số phải trả, nhật ký giữ số cũ.
            if data.undo and not before or not data.undo and (person["missing_rates"] or data.total == before):
                raise InvalidTuition("Kiểm tra lại đơn giá và số tiền đã trả.")
            if not payment:
                payment = SalaryPayment(assistant_id=uid, month=data.month)
                self.repo.db.add(payment)
            payment.paid = 0 if data.undo else data.total
            payment.version = data.version + 1
            record(self.repo.db, teacher, "teacher", "Tài chính", "Ghi nhận lương đã trả",
                   f"#{uid} · {data.month}", 204, None, {"Đã trả": [before, payment.paid]})

    def set_rate(self, teacher, data):
        if not 2000 <= data.starts_on.year <= 2100:
            raise InvalidTuition("Ngày áp dụng phải trong khoảng 2000–2100.")
        with self.repo.db.begin():
            self._staff(teacher, lock=True)
            rate = self.repo.rate(data.starts_on)
            if rate and rate.version == data.version + 1 and rate.amount == data.amount:
                return  # Gửi lại đúng yêu cầu vừa lưu.
            if data.version != (rate.version if rate else 0):
                raise TuitionConflict("Mức lương đã thay đổi. Hãy tải lại.")
            before = rate.amount if rate else None
            if not rate:
                rate = SalaryRate(starts_on=data.starts_on)
                self.repo.db.add(rate)
            rate.amount, rate.version = data.amount, data.version + 1
            record(self.repo.db, teacher, "teacher", "Tài chính", "Mức lương mỗi buổi",
                   data.starts_on.isoformat(), 204, None, {"Số tiền": [before, data.amount]})

    def confirm(self, teacher, sid, data):
        with self.repo.db.begin():
            people = self._staff(teacher, lock=True)
            if data.assistant_id is not None and data.assistant_id not in people:
                raise InvalidTuition("Người nhận công phải là trợ giảng.")
            row = self.repo.lesson(sid)
            if not row:
                raise TuitionNotFound("Buổi học không tồn tại hoặc đã bị hủy.")
            now = clock.center_local_now()
            if row.ends_at > now:
                raise TuitionConflict("Buổi học chưa kết thúc.")
            decision = self.repo.decision(sid)
            if (decision and row.owner == data.scheduled_id and decision.version == data.version + 1
                    and (decision.assistant_id, decision.reason) == (data.assistant_id, data.reason)):
                return  # Gửi lại đúng yêu cầu vừa lưu.
            if row.owner != data.scheduled_id or (row.version or 0) != data.version:
                raise TuitionConflict("Phân công hoặc công thực tế đã thay đổi. Hãy tải lại.")
            if not decision:
                decision = WorkDecision(session_id=sid)
                self.repo.db.add(decision)
            decision.assistant_id, decision.reason = data.assistant_id, data.reason
            decision.version, decision.decided_at, decision.decided_by = data.version + 1, now, teacher
            record(self.repo.db, teacher, "teacher", "Tài chính", "Xác nhận công" if data.assistant_id else "Bỏ công",
                   f"Buổi #{sid}", 204, None, {"Trợ giảng": [credited_owner(row), data.assistant_id],
                                              "Lý do": [row.reason, data.reason]})
