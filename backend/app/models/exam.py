"""Kỳ thi và người dự thi. Thiết kế: docs/design/exam-room.md mục 4.

Các bảng Phòng thi ảo chia theo cụm:
- exam_source.py: tệp đề gốc, việc đọc đề.
- exam_paper.py: đề và khóa đáp án.
- exam.py (file này): kỳ thi, người dự thi.
- exam_attempt.py: lượt thi, sự kiện, nộp muộn, lịch sử chấm.

Quy ước chung:
- Giờ là giờ Việt Nam không múi giờ, luôn lấy từ core.clock.center_local_now().
- Trạng thái dùng String kèm CheckConstraint (đổi giá trị không cần ALTER ENUM).
- `version` là khóa lạc quan: mọi UPDATE sửa đề/kỳ thi phải kèm WHERE version = :đã_đọc.
"""

from datetime import datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.base import Base


class Exam(Base):
    """Kỳ thi: một đề, một cửa sổ thời gian, một danh sách người dự thi."""

    __tablename__ = "exams"
    __table_args__ = (
        Index("ix_exams_status_opens_at", "status", "opens_at"),
        Index("ix_exams_status_results_scheduled_at", "status", "results_scheduled_at"),
        CheckConstraint("opens_at < closes_at", name="ck_exams_window"),
        CheckConstraint("duration_minutes > 0", name="ck_exams_duration"),
        CheckConstraint("kind IN ('exam', 'homework', 'practice')", name="ck_exams_kind"),
        CheckConstraint("status IN ('draft', 'published', 'cancelled')", name="ck_exams_status"),
        CheckConstraint(
            "status = 'draft' OR (paper_id IS NOT NULL AND title IS NOT NULL "
            "AND opens_at IS NOT NULL AND closes_at IS NOT NULL AND duration_minutes IS NOT NULL)",
            name="ck_exams_complete_outside_draft",
        ),
        UniqueConstraint("created_by", "autosave_key", name="uq_exams_owner_autosave_key"),
    )
    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    paper_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("exam_papers.id"), nullable=True)
    source_file_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("exam_source_files.id", name="fk_exams_source_file_id"), nullable=True, index=True,
    )
    created_by: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False)
    title: Mapped[str | None] = mapped_column(String(255), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    kind: Mapped[str] = mapped_column(String(12), nullable=False, server_default="exam")
    opens_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    closes_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    homework_week: Mapped[int | None] = mapped_column(Integer, nullable=True)
    homework_mode: Mapped[str | None] = mapped_column(String(12), nullable=True)
    practice_grade: Mapped[int | None] = mapped_column(Integer, nullable=True)
    practice_tags: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    schedule_inputs: Mapped[dict[str, str] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    audience: Mapped[dict[str, list[int]] | None] = mapped_column(JSON(none_as_null=True), nullable=True)
    duration_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    late_entry_policy: Mapped[str] = mapped_column(String(20), nullable=False, default="cut_at_close")
    results_visible_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    results_scheduled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    show_correct_answers: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="0")
    # Học sinh vào phòng chờ trước giờ mở EARLY_ENTRY_MINUTES phút. Đề và giờ làm bài vẫn bắt đầu đúng opens_at.
    early_entry: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="1")
    # Đề mới tải cho kỳ thi được đưa vào Kho đề lúc phát hành.
    save_to_bank: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="1")
    # Đề Word: đảo thứ tự câu và phương án cho từng học sinh. False: mọi em thấy đúng thứ tự trong tệp, điều kiện
    # để sau này cho xem nguyên trang. None: cô chưa chọn (màn Tạo kỳ thi sẽ hỏi), khi thi coi như đảo.
    # Đổi được khi còn nháp; phát hành rồi thì giữ nguyên.
    shuffle_questions: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    page_view: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    status: Mapped[str] = mapped_column(String(10), nullable=False, default="draft")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    autosave_key: Mapped[str | None] = mapped_column(String(36), nullable=True)
    discarded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class ExamParticipant(Base):
    """Chỉ người có tên ở đây mới vào được phòng. Khóa chính (exam_id, student_id) chặn thêm trùng."""

    __tablename__ = "exam_participants"
    __table_args__ = (
        Index("ix_homework_lesson", "homework_session_id", "student_id"),
        CheckConstraint("added_via IN ('class', 'student')", name="ck_exam_participants_added_via"),
    )
    exam_id = Column(Integer, ForeignKey("exams.id"), primary_key=True)
    student_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    # Original lesson stays fixed when a student temporarily transfers to another class.
    homework_session_id = Column(Integer, nullable=True)
    homework_due_at = Column(DateTime, nullable=True)
    added_via = Column(String(10), nullable=False)
    class_id = Column(Integer, ForeignKey("classes.id"), nullable=True)
