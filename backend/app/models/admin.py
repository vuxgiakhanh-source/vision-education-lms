from sqlalchemy import JSON, Column, Date, DateTime, Index, Integer, String

from app.core.base import Base


class AdminSettings(Base):
    __tablename__ = "admin_settings"
    id = Column(Integer, primary_key=True, autoincrement=False)
    version = Column(Integer, nullable=False)
    data = Column(JSON, nullable=False)


class AuditEntry(Base):
    __tablename__ = "admin_audit"
    __table_args__ = (Index("ix_admin_audit_actor", "actor", "id"),)
    id = Column(Integer, primary_key=True)
    at = Column(DateTime, nullable=False, index=True)
    actor = Column(Integer)
    role = Column(String(32))
    area = Column(String(36), nullable=False)
    action = Column(String(100), nullable=False)
    target = Column(String(255), nullable=False)
    status = Column(Integer, nullable=False)
    ip = Column(String(64))
    changes = Column(JSON, nullable=False)


class Activity(Base):
    """One row per user per Vietnam calendar day, regardless of tabs."""
    __tablename__ = "admin_activity"
    day = Column(Date, primary_key=True)
    uid = Column(Integer, primary_key=True, autoincrement=False)
    seen = Column(DateTime, nullable=False, index=True)
    area = Column(String(24), nullable=False)
    views = Column(Integer, nullable=False)
    materials = Column(Integer, nullable=False)


class PresenceWindow(Base):
    """One continuous pulse interval per account, across devices and calendar days."""
    __tablename__ = "admin_presence"
    id = Column(Integer, primary_key=True)
    uid = Column(Integer, nullable=False, index=True)
    started = Column(DateTime, nullable=False)
    seen = Column(DateTime, nullable=False, index=True)
    device = Column(String(24), nullable=False)
    browser = Column(String(24), nullable=False)
    ip = Column(String(64))


class MetricSample(Base):
    __tablename__ = "admin_samples"
    at = Column(DateTime, primary_key=True)
    source = Column(String(60), primary_key=True)
    online = Column(Integer, nullable=False, default=0)
    data = Column(JSON, nullable=False)
