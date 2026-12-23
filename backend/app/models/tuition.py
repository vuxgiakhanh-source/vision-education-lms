from sqlalchemy import BigInteger, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint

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


class AttendanceCharge(Base):
    """Receipt anchor only. Current balance comes from closed attendance."""
    __tablename__ = "attendance_charges"
    charge_id = Column(Integer, ForeignKey("tuition_charges.id", ondelete="CASCADE"), primary_key=True)


class TuitionReceipt(Base):
    __tablename__ = "tuition_receipts"
    __table_args__ = (CheckConstraint("amount > 0", name="ck_tuition_receipt_positive"),
                      Index("uq_receipt_replaces", "replaces_id", unique=True))

    id = Column(String(36), primary_key=True)
    charge_id = Column(Integer, ForeignKey("tuition_charges.id"), nullable=False, index=True)
    amount = Column(BigInteger, nullable=False)
    received_on = Column(Date, nullable=False)
    method = Column(String(12), nullable=False)
    cancelled_at = Column(DateTime, nullable=True)
    replaces_id = Column(String(36))
    cancellation_reason = Column(String(250), nullable=True)


class TuitionRate(Base):
    __tablename__ = "tuition_rates"
    __table_args__ = (
        UniqueConstraint("teacher_id", "scope", "target", "starts_on", name="uq_tuition_rate_start"),
        CheckConstraint("scope IN ('grade','student','session')", name="ck_rate_scope"),
        CheckConstraint("kind IN ('fixed','percent','discount')", name="ck_rate_kind"),
        CheckConstraint("value >= 0 AND value <= 100000000", name="ck_rate_value"),
        CheckConstraint("ends_on IS NULL OR ends_on >= starts_on", name="ck_rate_dates"),
    )

    id = Column(Integer, primary_key=True)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    scope = Column(String(12), nullable=False)
    target = Column(Integer, nullable=False)
    kind = Column(String(12), nullable=False)
    value = Column(Integer, nullable=False)
    starts_on = Column(Date, nullable=False)
    ends_on = Column(Date)
    version = Column(Integer, nullable=False, default=1)
