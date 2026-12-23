from sqlalchemy import JSON, BigInteger, Boolean, CheckConstraint, Column, DateTime, ForeignKey, Integer, String, UniqueConstraint

from app.core.base import Base


class GradeMaterial(Base):
    """Tài liệu dùng chung cho mọi lớp cùng khối. Tệp nằm trên đĩa, bảng này giữ thông tin."""

    __tablename__ = "grade_materials"
    __table_args__ = (
        # Trình duyệt sinh mã cho từng tệp, nên gửi lại khi mất mạng không tạo tài liệu thứ hai.
        UniqueConstraint("upload_id", name="uq_grade_materials_upload_id"),
        CheckConstraint("grade IN (10, 11, 12)", name="ck_grade_materials_grade"),
        CheckConstraint("kind IN ('lesson', 'exercise', 'review', 'summary', 'other')", name="ck_grade_materials_kind"),
        CheckConstraint("teaching_week >= 1", name="ck_grade_materials_teaching_week"),
    )
    id = Column(Integer, primary_key=True)
    upload_id = Column(String(36), nullable=False)
    grade = Column(Integer, nullable=False, index=True)
    name = Column(String(255), nullable=False)
    description = Column(String(250), nullable=False)
    kind = Column(String(10), nullable=False)
    teaching_week = Column(Integer, nullable=True)
    topic = Column(String(100), nullable=True)
    is_reference = Column(Boolean, nullable=False)
    size_bytes = Column(BigInteger, nullable=False)
    storage_path = Column(String(100), nullable=False)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime, nullable=False)
    updated_at = Column(DateTime, nullable=False)


class TeacherFolderTree(Base):
    __tablename__ = "teacher_folder_trees"

    teacher_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    scope = Column(String(12), primary_key=True)
    version = Column(Integer, nullable=False)
    nodes = Column(JSON, nullable=False)
    assignments = Column(JSON, nullable=False)


class DocumentFolderTree(Base):
    """Shared chapters, lessons and question types. Assignments here are documents only."""

    __tablename__ = "document_folder_tree"
    __table_args__ = (CheckConstraint("id = 1", name="ck_document_folder_tree_singleton"),)
    id = Column(Integer, primary_key=True, autoincrement=False)
    version = Column(Integer, nullable=False)
    nodes = Column(JSON, nullable=False)
    assignments = Column(JSON, nullable=False)
