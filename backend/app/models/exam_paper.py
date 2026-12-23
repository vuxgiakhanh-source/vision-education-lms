"""Đề và khóa đáp án. Thiết kế: docs/design/exam-room.md mục 4.

Quy ước chung của các bảng Phòng thi ảo: xem app/models/exam.py.
"""

from sqlalchemy import JSON, CheckConstraint, Column, DateTime, ForeignKey, Integer, String, UniqueConstraint

from app.core.base import Base


class PaperCategories(Base):
    __tablename__ = "paper_categories"
    __table_args__ = (CheckConstraint("id = 1", name="ck_paper_categories_singleton"),)
    id = Column(Integer, primary_key=True, autoincrement=False)
    version = Column(Integer, nullable=False)
    names = Column(JSON, nullable=False)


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
    bank_labels = Column(JSON(none_as_null=True), nullable=True)
    question_classification = Column(JSON(none_as_null=True), nullable=True)
    question_topics = Column(JSON(none_as_null=True), nullable=True)
    # NULL: tự mở theo kỳ thi đã kết thúc. 0: ẩn. 10–12: chỉ mở cho khối đã chọn.
    practice_grade = Column(Integer, nullable=True)
    question_difficulties = Column(JSON(none_as_null=True), nullable=True)
    structure_hash = Column(String(64), nullable=False)
    status = Column(String(10), nullable=False, default="draft")
    locked_at = Column(DateTime, nullable=True)
    version = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime, nullable=False)
    visibility = Column(String(10), nullable=False, default="private", server_default="private")
    client_key = Column(String(36), nullable=True)


class ExamAnswerKey(Base):
    """Đáp án nguồn cho đề và tự luyện. Khi phát hành, ExamGradingKey giữ bản riêng."""

    __tablename__ = "exam_answer_keys"
    paper_id = Column(Integer, ForeignKey("exam_papers.id"), primary_key=True)
    key = Column(JSON, nullable=False)
    scoring = Column(JSON, nullable=False)
    version = Column(Integer, nullable=False, default=1)


class ExamAnswerKeyRevision(Base):
    """Bản đáp án cũ bị thay khi cô sửa đáp án sau phát hành, kèm ai sửa và lúc nào.

    Lịch sử trước khi tách khóa theo kỳ vẫn nằm ở đây. Sau khi tách, tra bản sửa của
    mỗi kỳ theo exam_id và answer_key_version tại ExamGradingRevision.
    """

    __tablename__ = "exam_answer_key_revisions"
    __table_args__ = (UniqueConstraint("paper_id", "version", name="uq_exam_answer_key_revisions_paper_version"),)
    id = Column(Integer, primary_key=True)
    paper_id = Column(Integer, ForeignKey("exam_papers.id"), nullable=False)
    version = Column(Integer, nullable=False)
    key = Column(JSON, nullable=False)
    replaced_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    replaced_at = Column(DateTime, nullable=False)
