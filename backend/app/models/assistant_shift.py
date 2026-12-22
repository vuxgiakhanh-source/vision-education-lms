from sqlalchemy import Column, DateTime, ForeignKey, Integer, String

from app.core.base import Base


class AssistantShift(Base):
    """One row per covered or recorded session. Otherwise use the class assignment."""
    __tablename__ = "assistant_shifts"
    session_id = Column(Integer, ForeignKey("class_sessions.id"), primary_key=True)
    assistant_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(12), nullable=False)


class ShiftRequest(Base):
    __tablename__ = "assistant_shift_requests"
    id = Column(Integer, primary_key=True)
    sender_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    recipient_id = Column(Integer, ForeignKey("users.id"))
    session_id = Column(Integer, ForeignKey("class_sessions.id"), nullable=False)
    exchange_id = Column(Integer, ForeignKey("class_sessions.id"))
    starts_at = Column(DateTime, nullable=False)
    exchange_at = Column(DateTime)
    status = Column(String(12), nullable=False, index=True)
    created_at = Column(DateTime, nullable=False)
    resolved_at = Column(DateTime)
