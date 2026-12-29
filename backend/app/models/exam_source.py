"""Tệp đề gốc và việc đọc đề. Thiết kế: docs/design/exam-room.md mục 4, docs/design/exam-room-import.md.

Quy ước chung của các bảng Phòng thi ảo: xem app/models/exam.py.
"""

from app.core.base import Base
from sqlalchemy import (
    JSON,
    BigInteger,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
)


class ExamSourceFile(Base):
    """Tệp đề cô tải lên. UNIQUE(owner_id, sha256) để tải trùng không tạo bản thứ hai."""

    __tablename__ = "exam_source_files"
    __table_args__ = (
        UniqueConstraint("owner_id", "sha256", name="uq_exam_source_files_owner_sha256"),
        CheckConstraint("kind IN ('pdf', 'docx', 'doc', 'xlsx')", name="ck_exam_source_files_kind"),
    )
    id = Column(Integer, primary_key=True)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    kind = Column(String(8), nullable=False)
    original_name = Column(String(255), nullable=False)
    sha256 = Column(String(64), nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    page_count = Column(Integer, nullable=True)
    storage_path = Column(String(500), nullable=False)
    created_at = Column(DateTime, nullable=False)


class ExamUploadWindow(Base):
    """One bounded list of recent upload admissions per account, shared across workers."""

    __tablename__ = "exam_upload_windows"
    owner_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True, autoincrement=False)
    attempts = Column(JSON, nullable=False)


class ExamImportJob(Base):
    """Việc đọc đề chạy ở tiến trình khác. request_id UNIQUE để gửi lại không tạo việc thứ hai."""

    __tablename__ = "exam_import_jobs"
    __table_args__ = (
        UniqueConstraint("request_id", name="uq_exam_import_jobs_request_id"),
        Index("ix_exam_import_jobs_status_id", "status", "id"),
        CheckConstraint("mode IN ('direct', 'ai')", name="ck_exam_import_jobs_mode"),
        CheckConstraint(
            "status IN ('queued', 'running', 'done', 'failed')", name="ck_exam_import_jobs_status"
        ),
    )
    id = Column(Integer, primary_key=True)
    source_file_id = Column(Integer, ForeignKey("exam_source_files.id"), nullable=False)
    mode = Column(String(10), nullable=False, default="direct")
    status = Column(String(10), nullable=False, default="queued")
    progress = Column(Integer, nullable=False, default=0)
    result = Column(JSON, nullable=True)
    error = Column(JSON, nullable=True)
    request_id = Column(String(64), nullable=False)
    locked_until = Column(DateTime, nullable=True)
    started_at = Column(DateTime, nullable=True)
    finished_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, nullable=False)
