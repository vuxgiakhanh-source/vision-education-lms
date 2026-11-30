"""Lượt thi, nhật ký sự kiện, phần nộp muộn và lịch sử chấm.

Thiết kế: docs/design/exam-room.md mục 4, docs/design/exam-room-concurrency.md.
Quy ước chung của các bảng Phòng thi ảo: xem app/models/exam.py.
"""

from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)

from app.core.base import Base


class ExamAttempt(Base):
    """Lượt thi của một học sinh.

    UNIQUE(exam_id, student_id, attempt_no): lượt đầu luôn có attempt_no = 1 nên bấm "Bắt đầu" lặp vẫn chỉ ra một dòng.
    Cô mở lượt mới cho em (làm lại từ đầu) thì thêm dòng attempt_no + 1; lượt có số lớn nhất là lượt tính điểm.
    "Mở lại lượt cũ" (gia hạn để làm tiếp) không tạo dòng mới.
    """

    __tablename__ = "exam_attempts"
    __table_args__ = (
        UniqueConstraint("exam_id", "student_id", "attempt_no", name="uq_exam_attempts_exam_student_no"),
        UniqueConstraint("receipt_code", name="uq_exam_attempts_receipt_code"),
        Index("ix_exam_attempts_exam_status", "exam_id", "status"),
        # quét chốt các lượt quá hạn (sweeper)
        Index("ix_exam_attempts_status_deadline", "status", "deadline_at"),
        CheckConstraint(
            "status IN ('in_progress', 'submitted', 'auto_submitted')", name="ck_exam_attempts_status"
        ),
    )
    id = Column(Integer, primary_key=True)
    exam_id = Column(Integer, ForeignKey("exams.id"), nullable=False)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    attempt_no = Column(Integer, nullable=False, default=1, server_default="1")
    # Chỉ có khi cô mở lượt mới cho em.
    granted_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    grant_reason = Column(String(200), nullable=True)
    started_at = Column(DateTime, nullable=False)
    deadline_at = Column(DateTime, nullable=False)
    status = Column(String(14), nullable=False, default="in_progress")
    answers = Column(JSON, nullable=False)
    answers_version = Column(Integer, nullable=False, default=0)
    # Tăng mỗi lần chuyển quyền ghi sang thiết bị khác; máy cũ gửi epoch cũ sẽ bị từ chối.
    write_epoch = Column(Integer, nullable=False, default=1)
    device_id = Column(String(64), nullable=True)
    # Hạt giống tráo câu/phương án, chốt lúc bắt đầu và không đổi (xem domain/shuffle.py).
    shuffle_seed = Column(BigInteger, nullable=True)
    # 0 giữ thứ tự gốc cho lượt đã mở trước khi triển khai trộn đề.
    shuffle_version = Column(Integer, nullable=False, server_default="0")
    last_sync_at = Column(DateTime, nullable=True)
    last_seen_at = Column(DateTime, nullable=True)
    # Số liệu cho cô theo dõi. Do trình duyệt báo, chỉ để cân nhắc, không tự trừ điểm hay khóa bài.
    # Lưu thẳng trên dòng lượt thi để màn giám sát chỉ đọc một bảng, không cộng dồn từ nhật ký sự kiện.
    current_item = Column(String(40), nullable=True)
    item_ms = Column(JSON, nullable=True)  # {"<mã câu>": số mili giây dừng ở câu, chỉ tính khi tab sáng}
    away_count = Column(Integer, nullable=False, default=0, server_default="0")  # lần ẩn tab/mất tiêu điểm
    away_ms = Column(BigInteger, nullable=False, default=0, server_default="0")
    fullscreen_exit_count = Column(Integer, nullable=False, default=0, server_default="0")
    offline_count = Column(Integer, nullable=False, default=0, server_default="0")
    submitted_at = Column(DateTime, nullable=True)
    submit_request_id = Column(String(64), nullable=True)
    receipt_code = Column(String(16), nullable=True)
    content_digest = Column(String(64), nullable=True)
    score = Column(Numeric(6, 2), nullable=True)
    max_score = Column(Numeric(6, 2), nullable=True)


class ExamAttemptEvent(Base):
    __tablename__ = "exam_attempt_events"
    __table_args__ = (Index("ix_exam_attempt_events_attempt_id_id", "attempt_id", "id"),)
    id = Column(BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True)
    attempt_id = Column(Integer, ForeignKey("exam_attempts.id"), nullable=False)
    type = Column(String(30), nullable=False)
    client_seq = Column(Integer, nullable=True)
    client_offset_ms = Column(Integer, nullable=True)
    server_at = Column(DateTime, nullable=False)
    payload = Column(JSON, nullable=True)


class ExamLateSubmission(Base):
    """Phần bài đến sau hạn ân hạn. Không tự thành bài chính thức; cô quyết định."""

    __tablename__ = "exam_late_submissions"
    __table_args__ = (
        Index("ix_exam_late_submissions_attempt_id", "attempt_id"),
        CheckConstraint(
            "decision IN ('pending', 'accepted', 'rejected')", name="ck_exam_late_submissions_decision"
        ),
    )
    id = Column(Integer, primary_key=True)
    attempt_id = Column(Integer, ForeignKey("exam_attempts.id"), nullable=False)
    answers = Column(JSON, nullable=False)
    received_at = Column(DateTime, nullable=False)
    reason = Column(String(100), nullable=True)
    decision = Column(String(10), nullable=False, default="pending")
    decided_by = Column(Integer, ForeignKey("users.id"), nullable=True)


class ExamGradeHistory(Base):
    """Lịch sử chấm: chấm lại khi sửa đáp án thì thêm dòng, không ghi đè."""

    __tablename__ = "exam_grade_history"
    id = Column(Integer, primary_key=True)
    attempt_id = Column(Integer, ForeignKey("exam_attempts.id"), nullable=False, index=True)
    answer_key_version = Column(Integer, nullable=False)
    score = Column(Numeric(6, 2), nullable=False)
    graded_at = Column(DateTime, nullable=False)
    reason = Column(String(30), nullable=False)
