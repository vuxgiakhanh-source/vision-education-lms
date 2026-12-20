from sqlalchemy import BigInteger, CheckConstraint, Column, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint

from app.core.base import Base


class TuitionCharge(Base):
    __tablename__ = "tuition_charges"
    __table_args__ = (
        UniqueConstraint("teacher_id", "student_id", "period", name="uq_tuition_charge_scope"),
        CheckConstraint("amount > 0", name="ck_tuition_charge_positive"),
    )

    id = Column(Integer, primary_key=True)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("students.user_id"), nullable=False)
    period = Column(Date, nullable=False)
    amount = Column(BigInteger, nullable=False)


class TuitionReceipt(Base):
    __tablename__ = "tuition_receipts"
    __table_args__ = (CheckConstraint("amount > 0", name="ck_tuition_receipt_positive"),)

    id = Column(String(36), primary_key=True)
    charge_id = Column(Integer, ForeignKey("tuition_charges.id"), nullable=False, index=True)
    amount = Column(BigInteger, nullable=False)
    received_on = Column(Date, nullable=False)
    method = Column(String(12), nullable=False)
    cancelled_at = Column(DateTime, nullable=True)
    cancellation_reason = Column(String(250), nullable=True)
