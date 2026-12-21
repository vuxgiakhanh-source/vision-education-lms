from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.student import Student
from app.models.tuition import TuitionCharge, TuitionReceipt
from app.models.user import User


class TuitionRepository:
    def __init__(self, db: Session):
        self.db = db

    def student_exists(self, student_id):
        return self.db.scalar(select(Student.user_id).where(Student.user_id == student_id)) is not None

    def charge(self, teacher, charge_id):
        return self.db.scalar(select(TuitionCharge).where(
            TuitionCharge.teacher_id == teacher, TuitionCharge.id == charge_id
        ).with_for_update())

    def receipt(self, id):
        return self.db.scalar(select(TuitionReceipt).where(TuitionReceipt.id == id))

    def paid(self, charge_id):
        return self.db.scalar(select(func.coalesce(func.sum(TuitionReceipt.amount), 0)).where(
            TuitionReceipt.charge_id == charge_id, TuitionReceipt.cancelled_at.is_(None)
        ))

    def charges(self, teacher, period):
        paid = select(func.coalesce(func.sum(TuitionReceipt.amount), 0)).where(
            TuitionReceipt.charge_id == TuitionCharge.id, TuitionReceipt.cancelled_at.is_(None)
        ).correlate(TuitionCharge).scalar_subquery()
        return self.db.execute(select(
            TuitionCharge.id, TuitionCharge.student_id, User.full_name.label("student"), TuitionCharge.amount,
            paid.label("paid"),
        ).join(User, User.id == TuitionCharge.student_id).where(
            TuitionCharge.teacher_id == teacher, TuitionCharge.period == period
        ).order_by(User.full_name, TuitionCharge.id)).mappings().all()

    def receipts(self, teacher, start, end):
        receipt = TuitionReceipt
        return self.db.execute(select(
            receipt.id, receipt.charge_id, TuitionCharge.student_id, User.full_name.label("student"), receipt.amount, TuitionCharge.period,
            receipt.received_on, receipt.method, receipt.cancelled_at, receipt.cancellation_reason,
        ).join(TuitionCharge, TuitionCharge.id == receipt.charge_id)
         .join(User, User.id == TuitionCharge.student_id)
         .where(TuitionCharge.teacher_id == teacher, receipt.received_on >= start, receipt.received_on < end)
         .order_by(receipt.received_on.desc(), receipt.id)).mappings().all()
