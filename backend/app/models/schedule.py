from app.core.base import Base
from sqlalchemy import CheckConstraint, String, Integer, Column, ForeignKey, DateTime, Boolean, JSON, Text, UniqueConstraint

class ClassSession(Base):
    __tablename__ = "class_sessions"
    __table_args__ = (
        UniqueConstraint("makeup_for_session_id", name="uq_class_sessions_makeup_source"),
        CheckConstraint("ends_at > starts_at", name="ck_class_sessions_time_range"),
        CheckConstraint("teaching_week >= 1", name="ck_class_sessions_teaching_week"),
        CheckConstraint(
            "status IN ('scheduled', 'cancelled')",
            name="ck_class_sessions_status"
        )
    )
    id = Column(Integer, primary_key=True)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=False)
    # NULL for legacy schedules. Never treat an isolated old slot as a recurring rule.
    schedule_kind = Column(String(12), nullable=True)
    teaching_week = Column(Integer, nullable=True)
    topic = Column(String(255), nullable=False)
    has_algebra = Column(Boolean, default=False)
    has_geometry = Column(Boolean, default=False)
    is_review = Column(Boolean, default=False)
    starts_at = Column(DateTime, nullable=False)
    ends_at = Column(DateTime, nullable=False)
    status = Column(String(20), nullable=False, default="scheduled")
    attendance_closed_at = Column(DateTime, nullable=True)
    attendance_note = Column(Text, nullable=True)
    makeup_for_session_id = Column(
        Integer, ForeignKey("class_sessions.id", name="fk_class_sessions_makeup_source", ondelete="SET NULL"), nullable=True,
    )
    makeup_requested_at = Column(DateTime, nullable=True)
    # Mã yêu cầu Thêm buổi đã tạo buổi này. Gửi lại cùng mã thì không tạo thêm, kể cả khi buổi đã bị dời hay cho nghỉ.
    request_id = Column(String(36), nullable=True, index=True)


class SessionAttendance(Base):
    __tablename__ = "session_attendances"

    session_id = Column(Integer, ForeignKey("class_sessions.id"), primary_key=True)
    student_id = Column(Integer, ForeignKey("students.user_id"), primary_key=True, index=True)


class SessionAbsence(Base):
    __tablename__ = "session_absences"

    session_id = Column(Integer, ForeignKey("class_sessions.id"), primary_key=True)
    # A closed snapshot refers to the account without locking the Student row used by transfers.
    student_id = Column(Integer, ForeignKey("users.id"), primary_key=True, index=True)
    # Keep the closed roster row when a teacher clears an existing presence.
    pending = Column(Boolean, nullable=False, server_default="0")


class SessionAttendanceNote(Base):
    __tablename__ = "session_attendance_notes"

    session_id = Column(Integer, ForeignKey("class_sessions.id", ondelete="CASCADE"), primary_key=True)
    student_id = Column(Integer, ForeignKey("students.user_id", ondelete="CASCADE"), primary_key=True, index=True)
    note = Column(Text, nullable=False)


class SessionsTransfer(Base):
    __tablename__ = "sessions_transfers"
    student_id = Column(Integer, ForeignKey("students.user_id"), primary_key=True)
    original_session_id = Column(Integer, ForeignKey("class_sessions.id"), primary_key=True)
    replacement_sessions_id = Column(Integer, ForeignKey("class_sessions.id"), nullable=True, default=None)
    superseded_at = Column(DateTime, nullable=True)
    requires_confirmation = Column(Boolean, nullable=False, server_default="0")
    attendance_addition = Column(String(6), nullable=True)
    attendance_addition_undo = Column(JSON(none_as_null=True), nullable=True)
