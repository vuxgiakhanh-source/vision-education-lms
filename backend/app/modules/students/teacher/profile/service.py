from datetime import date

from app.core.clock import center_local_now
from app.models.student import Student
from app.models.user import User

from .exceptions import InvalidProfile, ProfileChanged, ProfileNotFound
from .repository import StudentProfileRepository
from .schemas import StudentProfile


class StudentProfileService:
    def __init__(self, repository: StudentProfileRepository):
        self.repository = repository

    def _find(self, student_id: int, *, lock: bool = False):
        pair = self.repository.find(student_id, lock=lock)
        if pair is None:
            raise ProfileNotFound("Không tìm thấy hồ sơ học sinh.")
        return pair

    @staticmethod
    def _profile(user: User, student: Student) -> StudentProfile:
        return StudentProfile(
            full_name=user.full_name, school_name=student.school_name or None,
            date_of_birth=student.date_of_birth, parent_phone=student.parent_phone or None,
            teacher_note=student.teacher_note, profile_version=student.profile_version,
        )

    def get(self, student_id: int) -> StudentProfile:
        return self._profile(*self._find(student_id))

    def update(self, student_id: int, data: StudentProfile) -> tuple[StudentProfile, bool]:
        if data.date_of_birth and not date(1000, 1, 1) <= data.date_of_birth <= center_local_now().date():
            raise InvalidProfile("Ngày sinh không hợp lệ hoặc ở tương lai.")
        with self.repository.transaction():
            user, student = self._find(student_id, lock=True)
            if student.profile_version != data.profile_version:
                raise ProfileChanged("Hồ sơ đã thay đổi. Hãy tải lại trước khi chỉnh sửa tiếp.")
            # Hồ sơ cũ có thể chưa có trường. Vẫn cho phép cập nhật ghi chú riêng.
            if student.school_name and not data.school_name:
                raise InvalidProfile("Vui lòng nhập tên trường.")
            if self._profile(user, student) == data:
                return data, False
            renamed = user.full_name != data.full_name
            user.full_name = data.full_name
            student.school_name = data.school_name
            student.date_of_birth = data.date_of_birth
            student.parent_phone = data.parent_phone
            student.teacher_note = data.teacher_note or None
            student.profile_version += 1
            return self._profile(user, student), renamed
