from app.core import clock
from app.modules.exams.homework import reassign_homework

from .exceptions import ClassNotFound, PlacementConflict
from .repository import ClassStudentsRepository
from .schemas import AddStudents


class ClassStudentsService:
    def __init__(self, repository: ClassStudentsRepository, assistant: int | None):
        self.assistant = assistant
        self.repo = repository

    @staticmethod
    def _open(group, now):
        return group.starts_at <= now and (group.ends_at is None or now < group.ends_at)

    def roster(self, class_id: int):
        group = self.repo.classroom(class_id)
        if group is None or (self.assistant is not None and group.assistant_id != self.assistant):
            raise ClassNotFound("Không tìm thấy lớp học.")
        now = clock.center_local_now()
        members = self.repo.members(group, now)
        available = self._open(group, now)
        candidates = self.repo.candidates(group.grade, now) if available and len(members) < group.default_capacity else []
        return dict(name=group.name, grade=group.grade, capacity=group.default_capacity,
                    can_add=available, members=members, candidates=candidates)

    def add(self, class_id: int, data: AddStudents):
        versions = {entry.student_id: entry.version for entry in data.students}
        if len(versions) != len(data.students):
            raise PlacementConflict("Danh sách có học sinh bị chọn trùng.")
        with self.repo.transaction():
            # Follow single placement's lock order. Read occupancy only after the class lock.
            students = self.repo.lock_students(list(versions))
            group = self.repo.classroom(class_id, lock=True)
            if group is None or (self.assistant is not None and group.assistant_id != self.assistant):
                raise ClassNotFound("Không tìm thấy lớp học.")
            now = clock.center_local_now()
            if not self._open(group, now):
                raise PlacementConflict("Lớp chưa mở hoặc đã kết thúc.")
            if len(students) != len(versions) or any(
                s.grade != group.grade or s.withdrawn_at is not None or s.enrollment_version != versions[s.user_id]
                for s in students
            ):
                raise PlacementConflict("Có học sinh không còn đủ điều kiện xếp vào lớp này.")
            if self.repo.unplaced_ids(list(versions), now) != set(versions):
                raise PlacementConflict("Có học sinh đã được xếp lớp.")
            counts = self.repo.enrollment.classes.get_enrollment_counts([class_id], now)
            seats = max(0, group.default_capacity - counts.get(class_id, 0))
            if seats < len(students):
                raise PlacementConflict(f"Lớp chỉ còn {seats} chỗ trống.")
            self.repo.enrollment.assign_many(list(versions), group, now.replace(microsecond=0))
            reassign_homework(self.repo.db, list(versions), group.grade, now)
            for student in students:
                student.enrollment_version += 1
