"""Lượt tự luyện của học sinh trên đề của cô. Tách khỏi exam_attempts: không tính điểm chính thức, không giám sát.

Quy ước giờ và trạng thái giống các bảng Phòng thi ảo (app/models/exam.py).
"""

from sqlalchemy import JSON, Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint

from app.core.base import Base


class PracticeAttempt(Base):
    """Một lần luyện một đề. Luyện bao nhiêu lần cũng được, nhưng mỗi lúc chỉ một lượt đang làm cho mỗi đề.

    `open_key` = 1 khi đang làm, NULL khi đã kết thúc. UNIQUE(student_id, paper_id, open_key) chặn lượt đang làm thứ
    hai (MySQL cho nhiều dòng NULL trong UNIQUE), nên hai yêu cầu "Bắt đầu" cùng lúc vẫn chỉ tạo một lượt.
    Tên đề, số câu, thời lượng, phiên bản đáp án, kết quả từng câu và đáp án đúng được chép vào lượt, nên sửa đáp án sau
    này không đổi kết quả cũ. Nội dung câu hỏi vẫn đọc từ exam_papers: đề không xóa được khi còn kỳ thi trỏ tới (khóa
    ngoại), lượt nào mất đề thì API trả 404 thay vì lỗi.
    """

    __tablename__ = "practice_attempts"
    __table_args__ = (
        UniqueConstraint("student_id", "paper_id", "open_key", name="uq_practice_attempts_open"),
        Index("ix_practice_attempts_student_started", "student_id", "started_at"),
        Index("ix_practice_attempts_status_deadline", "status", "deadline_at"),
        CheckConstraint(
            "status IN ('in_progress', 'submitted', 'auto_submitted', 'cancelled')", name="ck_practice_attempts_status"
        ),
        CheckConstraint(
            "(status = 'in_progress' AND open_key = 1) OR (status <> 'in_progress' AND open_key IS NULL)",
            name="ck_practice_attempts_open_key",
        ),
        CheckConstraint("duration_minutes > 0", name="ck_practice_attempts_duration"),
    )
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    paper_id = Column(Integer, ForeignKey("exam_papers.id"), nullable=False, index=True)
    paper_title = Column(String(255), nullable=False)
    question_count = Column(Integer, nullable=False)
    duration_minutes = Column(Integer, nullable=False)
    started_at = Column(DateTime, nullable=False)
    deadline_at = Column(DateTime, nullable=False)
    submitted_at = Column(DateTime, nullable=True)
    status = Column(String(14), nullable=False, default="in_progress")
    open_key = Column(Integer, nullable=True)
    answers = Column(JSON, nullable=False)
    answers_version = Column(Integer, nullable=False, default=0)
    # {"questions": {mã câu: {"status", "right"?, "total"?}}, "correct_answers": {mã câu: đáp án}}, có khi đã chấm.
    results = Column(JSON, nullable=True)
    correct_count = Column(Integer, nullable=True)
    answer_key_version = Column(Integer, nullable=True)


class PracticeQuestionEvent(Base):
    """Thao tác cá nhân trên câu hỏi. Đề và khóa đáp án vẫn nằm ở bản gốc."""
    __tablename__ = "practice_question_events"
    __table_args__ = (
        UniqueConstraint("student_id", "client_key", name="uq_practice_question_event_request"),
        Index("ix_practice_question_event_student", "student_id", "id"),
    )
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    paper_id = Column(Integer, ForeignKey("exam_papers.id"), nullable=False)
    question_id = Column(String(40), nullable=False)
    client_key = Column(String(36), nullable=False)
    created_at = Column(DateTime, nullable=False)
    action = Column(String(12), nullable=False)
    data = Column(JSON, nullable=False)


class PracticeCollection(Base):
    """Store references only so access to teacher questions can expire."""
    __tablename__ = "practice_collections"
    student_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    id = Column(String(36), primary_key=True)
    title = Column(String(120), nullable=False)
    grade = Column(Integer, nullable=False)
    questions = Column(JSON, nullable=False)
    created_at = Column(DateTime, nullable=False)
    removed = Column(Boolean, nullable=False, default=False)


class PracticeRandomSet(Base):
    """Ordered references to answer events, without copying questions or solutions."""
    __tablename__ = "practice_random_sets"
    __table_args__ = (
        UniqueConstraint("student_id", "client_key", name="uq_random_set_student_key"),
        Index("ix_random_set_history", "student_id", "submitted_at"),
    )
    id = Column(Integer, primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    client_key = Column(String(36), nullable=False)
    title = Column(String(255), nullable=False)
    question_count = Column(Integer, nullable=False)
    collection_id = Column(String(36))
    draw = Column(JSON(none_as_null=True), nullable=True)
    answer_keys = Column(JSON, nullable=False)
    started_at = Column(DateTime, nullable=False)
    submitted_at = Column(DateTime)
    checked = Column(Integer, nullable=False)
    correct = Column(Integer, nullable=False)


class PracticeCalendar(Base):
    """One recurring calendar shared by all grades at the centre."""

    __tablename__ = "practice_calendar"
    id = Column(Integer, primary_key=True, autoincrement=False)
    version = Column(Integer, nullable=False)
    boundaries = Column(JSON, nullable=False)
