from sqlalchemy import BigInteger, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String

from app.core.base import Base


class AssistantLock(Base):
    __tablename__ = "assistant_locks"
    __table_args__ = (Index("ix_assistant_locks_period", "assistant_id", "since"),)
    id = Column(Integer, primary_key=True)
    assistant_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    since = Column(DateTime, nullable=False)
    until = Column(DateTime)


class SalaryRate(Base):
    __tablename__ = "salary_rates"
    __table_args__ = (CheckConstraint("amount > 0", name="ck_salary_positive"),)
    starts_on = Column(Date, primary_key=True)
    amount = Column(Integer, nullable=False)
    version = Column(Integer, nullable=False)


class AssistantRate(Base):
    __tablename__ = "assistant_rates"
    __table_args__ = (CheckConstraint("amount > 0", name="ck_personal_positive"),
                      CheckConstraint("ends_on >= starts_on", name="ck_personal_dates"))
    assistant_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    starts_on = Column(Date, primary_key=True)
    ends_on = Column(Date)
    # A null amount restores the common rate from this date.
    amount = Column(Integer)
    version = Column(Integer, nullable=False)


class SalaryPayment(Base):
    __tablename__ = "salary_payments"
    __table_args__ = (CheckConstraint("paid >= 0", name="ck_paid_nonnegative"),)
    assistant_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    month = Column(String(7), primary_key=True)
    paid = Column(BigInteger, nullable=False)
    version = Column(Integer, nullable=False)


class WorkDecision(Base):
    __tablename__ = "work_decisions"
    session_id = Column(Integer, ForeignKey("class_sessions.id"), primary_key=True)
    # NULL means explicitly excluded by the teacher, not an unassigned shift.
    assistant_id = Column(Integer, ForeignKey("users.id"))
    reason = Column(String(250), nullable=False)
    version = Column(Integer, nullable=False)
    decided_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    decided_at = Column(DateTime, nullable=False)
