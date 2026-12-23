from sqlalchemy import select

from app.core.enums.user_role import UserRole
from app.models.payroll import AssistantLock, AssistantRate, SalaryPayment, SalaryRate, WorkDecision
from app.models.schedule import ClassSession
from app.models.user import User
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository


class PayrollRepository:
    def __init__(self, db):
        self.db = db
        self.shifts = ShiftRepository(db)

    def staff(self, teacher, lock=False):
        query = select(User.id, User.role, User.full_name, User.is_active, User.access_version).where(
            (User.role == UserRole.TEACHING_ASSISTANT) | (User.id == teacher)
        ).order_by(User.id)
        if lock:
            query = query.with_for_update()
        return {r.id: r for r in self.db.execute(query)}

    def locked_since(self):
        """Ngày bắt đầu lần khóa đang có hiệu lực của từng trợ giảng."""
        return dict(self.db.execute(select(AssistantLock.assistant_id, AssistantLock.since)
                                    .where(AssistantLock.until.is_(None))).all())

    def rates(self):
        return self.db.scalars(select(SalaryRate).order_by(SalaryRate.starts_on)).all()

    def rate(self, day):
        return self.db.get(SalaryRate, day, with_for_update=True)

    def personal_rates(self):
        return self.db.scalars(select(AssistantRate).order_by(AssistantRate.starts_on)).all()

    def personal_rate(self, uid, day):
        return self.db.get(AssistantRate, (uid, day), with_for_update=True)

    def payments(self, month):
        return {p.assistant_id: p for p in self.db.scalars(
            select(SalaryPayment).where(SalaryPayment.month == month))}

    def payment(self, uid, month):
        return self.db.get(SalaryPayment, (uid, month), with_for_update=True)

    def lesson(self, sid):
        # Use the staff -> lesson lock order used by scheduling writes.
        if self.db.get(ClassSession, sid, with_for_update=True) is None:
            return None
        return next(iter(self.shifts.work(ClassSession.id == sid)), None)

    def decision(self, sid):
        return self.db.get(WorkDecision, sid, with_for_update=True)
