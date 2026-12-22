from datetime import datetime, timedelta

from app.core import clock

from .exceptions import PromotionConflict
from .repository import PromotionRepository
from .schemas import (
    PromoteStudents,
    PromotionPreview,
    PromotionResult,
    PromotionStudent,
)

# Năm học mới bắt đầu từ lúc cô chuyển khối, không theo tháng cố định. Khoảng này chỉ để chặn bấm nhầm lần hai:
# dài hơn một đợt chuyển khối, ngắn hơn một năm học.
REPEAT_GUARD = timedelta(days=180)


def recently_promoted(promoted_at: datetime | None, now: datetime) -> bool:
    return promoted_at is not None and promoted_at > now - REPEAT_GUARD


class PromotionService:
    def __init__(self, repository: PromotionRepository):
        self.repo = repository

    def preview(self) -> PromotionPreview:
        now = clock.center_local_now()
        with self.repo.transaction():
            rows = self.repo.promotable_students()
            unplaced = self.repo.unplaced_ids([row.user_id for row in rows], now)
        return PromotionPreview(students=[
            PromotionStudent(
                student_id=row.user_id, full_name=row.full_name, phone_number=row.phone_number, grade=row.grade,
                next_grade=row.grade + 1, version=row.enrollment_version,
                status="promoted" if recently_promoted(row.promoted_at, now)
                else "ready" if row.user_id in unplaced else "in_class",
                promoted_at=row.promoted_at,
            ) for row in rows
        ])

    def promote(self, data: PromoteStudents) -> PromotionResult:
        """Lên một khối cho các em được chọn. Có một em không hợp lệ thì không đổi em nào."""
        versions = {entry.student_id: entry.version for entry in data.students}
        if len(versions) != len(data.students):
            raise PromotionConflict("Danh sách có học sinh bị chọn trùng.")
        with self.repo.transaction():
            # Xếp lớp cũng khóa học sinh trước, nên không em nào được xếp vào lớp khối cũ giữa lúc kiểm tra và lúc lưu.
            students = self.repo.lock_students(list(versions))
            now = clock.center_local_now()
            if len(students) != len(versions) or any(
                s.withdrawn_at is not None or s.enrollment_version != versions[s.user_id]
                or recently_promoted(s.promoted_at, now) for s in students
            ):
                raise PromotionConflict("Danh sách học sinh vừa thay đổi. Tải lại trước khi chuyển khối.")
            if any(s.grade == 12 for s in students):
                raise PromotionConflict("Khối 12 không chuyển khối. Dùng Kết thúc lớp khi các em học xong.")
            placed = len(students) - len(self.repo.unplaced_ids(list(versions), now))
            if placed:
                raise PromotionConflict(
                    f"Còn {placed} học sinh đang thuộc lớp. Kết thúc lớp hoặc cho các em rời lớp trước khi chuyển khối."
                )
            effective_at = now.replace(microsecond=0)
            for student in students:
                student.grade += 1
                student.promoted_at = effective_at
                student.enrollment_version += 1
            return PromotionResult(promoted=len(students))
