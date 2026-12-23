from sqlalchemy import BigInteger, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String

from app.core.base import Base


class TuitionAdjustment(Base):
    __tablename__ = "tuition_adjustments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_adjustment_positive"),
        CheckConstraint("kind IN ('carry','refund')", name="ck_adjustment_kind"),
        Index("ix_adjustment_period", "teacher_id", "period", "student_id"),
        Index("ix_adjustment_history", "teacher_id", "occurred_on"),
    )

    id = Column(String(36), primary_key=True)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("students.user_id"), nullable=False)
    period = Column(Date, nullable=False)
    kind = Column(String(8), nullable=False)
    amount = Column(BigInteger, nullable=False)
    occurred_on = Column(Date, nullable=False)
    method = Column(String(12))
    reason = Column(String(250))
    created_at = Column(DateTime, nullable=False)
