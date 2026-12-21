from sqlalchemy import JSON, Column, ForeignKey, Integer, String, Text

from app.core.base import Base


class TeacherQuestion(Base):
    __tablename__ = "teacher_questions"

    id = Column(String(36), primary_key=True)
    teacher_id = Column(Integer, ForeignKey("users.id"), index=True, nullable=False)
    grade = Column(String(2), nullable=False)
    topic = Column(String(200), nullable=False)
    level = Column(String(30), nullable=False)
    content = Column(Text, nullable=False)
    options = Column(JSON(none_as_null=True), nullable=True)
    answer = Column(Text, nullable=False)
    version = Column(Integer, nullable=False)
