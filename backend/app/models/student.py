from app.core.base import Base
from sqlalchemy import Integer, Column, ForeignKey, CheckConstraint, Date, DateTime, String, Text, JSON


class Student(Base):
    __tablename__ = "students"
    __table_args__ = (
        CheckConstraint(
            "grade IN (10, 11, 12)",
            name="ck_students_grade"
        ),
    )
    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    grade = Column(Integer, nullable=False)
    date_of_birth = Column(Date, nullable=True)
    school_name = Column(String(255), nullable=True)
    parent_phone = Column(String(10), nullable=True)
    teacher_note = Column(Text, nullable=True)
    profile_version = Column(Integer, nullable=False, default=0, server_default="0")
    withdrawn_at = Column(DateTime, nullable=True)
    # Lúc cô chuyển khối gần nhất; năm học mới của em bắt đầu từ đây.
    promoted_at = Column(DateTime, nullable=True)
    # Mốc chuyển khối trước đó, để hoàn tác một lần chuyển nhầm mà không mất mốc năm học cũ.
    previous_promoted_at = Column(DateTime, nullable=True)
    enrollment_version = Column(Integer, nullable=False, default=0, server_default="0")


class StudentImportReceipt(Base):
    __tablename__ = "student_import_receipts"

    teacher_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    input_digest = Column(String(64), primary_key=True)
    fingerprint = Column(String(64), nullable=False)
    class_ids = Column(JSON, nullable=False)
