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
            rows = self.repo.promotable_students(now - REPEAT_GUARD)
            unplaced = self.repo.unplaced_ids([row.user_id for row in rows], now)
            used = self.repo.used_new_grade([row.user_id for row in rows if recently_promoted(row.promoted_at, now)])
        return PromotionPreview(students=[
            PromotionStudent(
                student_id=row.user_id, full_name=row.full_name, phone_number=row.phone_number, grade=row.grade,
                next_grade=row.grade + 1, version=row.enrollment_version,
                status="promoted" if recently_promoted(row.promoted_at, now)
                else "ready" if row.user_id in unplaced else "in_class",
                promoted_at=row.promoted_at,
                can_undo=recently_promoted(row.promoted_at, now) and row.user_id not in used,
            ) for row in rows
        ])

    def _lock(self, data: PromoteStudents):
        versions = {entry.student_id: entry.version for entry in data.students}
        if len(versions) != len(data.students):
            raise PromotionConflict("Danh sách có học sinh bị chọn trùng.")
        # Xếp lớp cũng khóa học sinh trước, nên không em nào được xếp vào lớp giữa lúc kiểm tra và lúc lưu.
        students = self.repo.lock_students(list(versions))
        if len(students) != len(versions) or any(
            s.withdrawn_at is not None or s.enrollment_version != versions[s.user_id] for s in students
        ):
            raise PromotionConflict("Danh sách học sinh vừa thay đổi. Tải lại trước khi chuyển khối.")
        return students

    def promote(self, data: PromoteStudents, actor: int) -> PromotionResult:
        """Lên một khối cho các em được chọn. Có một em không hợp lệ thì không đổi em nào."""
        with self.repo.transaction():
            students = self._lock(data)
            now = clock.center_local_now()
            if any(recently_promoted(s.promoted_at, now) for s in students):
                raise PromotionConflict("Danh sách học sinh vừa thay đổi. Tải lại trước khi chuyển khối.")
            if any(s.grade == 12 for s in students):
                raise PromotionConflict("Khối 12 không chuyển khối. Dùng Kết thúc lớp khi các em học xong.")
            placed = len(students) - len(self.repo.unplaced_ids([s.user_id for s in students], now))
            if placed:
                raise PromotionConflict(
                    f"Còn {placed} học sinh đang thuộc lớp. Kết thúc lớp hoặc cho các em rời lớp trước khi chuyển khối."
                )
            effective_at = now.replace(microsecond=0)
            for student in students:
                self.repo.record(actor, "Chuyển khối", student, student.grade, student.grade + 1)
                student.grade += 1
                student.previous_promoted_at = student.promoted_at
                student.promoted_at = effective_at
                student.enrollment_version += 1
            return PromotionResult(promoted=len(students))

    def undo(self, data: PromoteStudents, actor: int) -> PromotionResult:
        """Đưa các em vừa chuyển nhầm về khối cũ. Có một em không hoàn tác được thì không đổi em nào."""
        with self.repo.transaction():
            students = self._lock(data)
            now = clock.center_local_now()
            if any(not recently_promoted(s.promoted_at, now) or s.grade == 10 for s in students):
                raise PromotionConflict("Chỉ hoàn tác được các em vừa chuyển khối. Tải lại danh sách để kiểm tra.")
            used = self.repo.used_new_grade([s.user_id for s in students])
            if used:
                raise PromotionConflict(
                    f"{len(used)} học sinh đã được xếp lớp hoặc đã làm bài ở khối mới. Cho các em rời lớp hoặc sửa khối "
                    "trong hồ sơ từng em thay vì hoàn tác."
                )
            for student in students:
                self.repo.record(actor, "Hoàn tác chuyển khối", student, student.grade, student.grade - 1)
                student.grade -= 1
                student.promoted_at = student.previous_promoted_at
                student.previous_promoted_at = None
                student.enrollment_version += 1
            return PromotionResult(promoted=len(students))
