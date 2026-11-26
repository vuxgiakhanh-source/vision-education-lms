"""Đề và khóa đáp án. Thiết kế: docs/design/exam-room.md mục 4.

Quy ước chung của các bảng Phòng thi ảo: xem app/models/exam.py.
"""

from sqlalchemy import JSON, CheckConstraint, Column, DateTime, ForeignKey, Integer, String, UniqueConstraint

from app.core.base import Base


class ExamPaper(Base):
    """Đề. `structure` (IR) bất biến khi status = locked.

    `visibility`: 'private' là đề chỉ dùng cho kỳ thi đã gắn, không hiện trong Kho đề; 'bank' là đề hiện trong
    Kho để dùng lại. Lưu đề và hiện đề trong Kho là hai việc riêng: tải tệp hay tạo đề không tự đưa đề vào Kho.
    `client_key`: khóa do trình duyệt sinh cho mỗi lần lưu đề, để gửi lại không tạo đề thứ hai.
    """

    __tablename__ = "exam_papers"
    __table_args__ = (
        CheckConstraint("kind IN ('pdf', 'structured')", name="ck_exam_papers_kind"),
        CheckConstraint("status IN ('draft', 'locked')", name="ck_exam_papers_status"),
        CheckConstraint("visibility IN ('private', 'bank')", name="ck_exam_papers_visibility"),
        UniqueConstraint("created_by", "client_key", name="uq_exam_papers_owner_client_key"),
    )
    id = Column(Integer, primary_key=True)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    title = Column(String(255), nullable=False)
    source_file_id = Column(Integer, ForeignKey("exam_source_files.id"), nullable=True)
    kind = Column(String(12), nullable=False)
    structure = Column(JSON, nullable=False)
    structure_hash = Column(String(64), nullable=False)
    status = Column(String(10), nullable=False, default="draft")
    locked_at = Column(DateTime, nullable=True)
    version = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime, nullable=False)
    visibility = Column(String(10), nullable=False, default="private", server_default="private")
    client_key = Column(String(36), nullable=True)


class ExamAnswerKey(Base):
    """Khóa đáp án nằm bảng riêng: API học sinh không bao giờ join bảng này."""

    __tablename__ = "exam_answer_keys"
    paper_id = Column(Integer, ForeignKey("exam_papers.id"), primary_key=True)
    key = Column(JSON, nullable=False)
    scoring = Column(JSON, nullable=False)
    version = Column(Integer, nullable=False, default=1)
