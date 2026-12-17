from sqlalchemy import CheckConstraint, Column, DateTime, ForeignKey, Integer, Numeric, String

from app.core.base import Base


class ScoreForm(Base):
    __tablename__ = "score_forms"
    session_id = Column(Integer, ForeignKey("class_sessions.id", ondelete="CASCADE"), primary_key=True, autoincrement=False)
    teacher_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    closed_at = Column(DateTime)
    version = Column(Integer, nullable=False, default=1)


class ScoreItem(Base):
    __tablename__ = "score_items"
    __table_args__ = {"sqlite_autoincrement": True}
    id = Column(Integer, primary_key=True)
    session_id = Column(Integer, ForeignKey("score_forms.session_id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(120), nullable=False)


class ScoreMark(Base):
    __tablename__ = "score_marks"
    __table_args__ = (CheckConstraint("score >= 0 AND score <= 10", name="ck_score_marks_range"),)
    item_id = Column(Integer, ForeignKey("score_items.id", ondelete="CASCADE"), primary_key=True)
    student_id = Column(Integer, ForeignKey("students.user_id"), primary_key=True)
    score = Column(Numeric(4, 2), nullable=False)
