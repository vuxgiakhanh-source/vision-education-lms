"""The exam and its graded homework own their key. The paper remains reusable."""
from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer

from app.core.base import Base


class ExamGradingKey(Base):
    __tablename__ = "exam_grading_keys"
    exam_id = Column(Integer, ForeignKey("exams.id", ondelete="CASCADE"), primary_key=True, autoincrement=False)
    key = Column(JSON, nullable=False)
    scoring = Column(JSON, nullable=False)
    version = Column(Integer, nullable=False)


class ExamGradingRevision(Base):
    __tablename__ = "exam_grading_revisions"
    exam_id = Column(Integer, ForeignKey("exams.id", ondelete="CASCADE"), primary_key=True)
    version = Column(Integer, primary_key=True)
    key = Column(JSON, nullable=False)
    replaced_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    replaced_at = Column(DateTime, nullable=False)
