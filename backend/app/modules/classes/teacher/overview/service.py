from collections import defaultdict
from collections.abc import Callable
from datetime import date, datetime, time, timedelta

from app.core import clock
from app.models.classroom import Class
from app.modules.exams.homework import (
    attach_new_lessons,
    reassign_homework,
    refresh_lesson_deadlines,
)
from app.modules.sessions.teacher.service import TEACHING_HOURS

from .exceptions import ClassConflict, ClassNotFound, InvalidSchedule
from .repository import ClassOverviewRepository
from .schemas import (
    AddSessionsResult,
    ClassOverview,
    CreateClass,
    EndClassResult,
    UpdateClass,
    WeeklySchedule,
)


def generate_times(data: WeeklySchedule):
    first, last = data.first_date, data.last_date
    if last and last < first:
        raise InvalidSchedule("Ngày kết thúc phải từ ngày học đầu tiên trở đi.")
    weekday = (first.weekday() + 1) % 7
    slots = {(slot.weekday, slot.shift) for slot in data.weekly_slots}
    if len(slots) != len(data.weekly_slots):
        raise InvalidSchedule("Có hai lịch học trùng thứ và ca.")
    if not any(day == weekday for day, _ in slots):
        raise InvalidSchedule("Ngày học đầu tiên phải khớp một thứ đã chọn.")
    times = []
    for day, shift in slots:
        offset = (day - weekday) % 7
        if offset > (date.max - first).days:
            raise InvalidSchedule("Ngày học vượt giới hạn lịch.")
        start = first + timedelta(days=offset)
        if last and start > last:
            raise InvalidSchedule("Khoảng ngày chưa bao gồm đủ các lịch đã chọn.")
        count = (last - start).days // 7 + 1 if last else 1
        if len(times) + count > 1000:
            raise InvalidSchedule("Tối đa 1.000 buổi mỗi lần tạo. Hãy chọn ngày kết thúc sớm hơn.")
        begin, end = TEACHING_HOURS[shift]
        for index in range(count):
            day_date = start + timedelta(weeks=index)
            times.append((datetime.combine(day_date, begin), datetime.combine(day_date, end)))
    return sorted(times)


def describe(classroom, sessions, students, now):
    if classroom.ends_at and classroom.ends_at <= now:
        status = "ended"
    elif any(row.starts_at <= now < row.ends_at for row in sessions):
        status = "live"
    elif classroom.starts_at > now or (sessions and sessions[0].starts_at > now):
        status = "upcoming"
    else:
        status = "active"
    remaining = [row for row in sessions if row.ends_at > now]
    slots = sorted({(row.starts_at.weekday(), row.starts_at.time(), row.ends_at.time())
                    for row in remaining or sessions})
    days = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
    return ClassOverview(
        id=classroom.id, name=classroom.name, grade=classroom.grade, capacity=classroom.default_capacity,
        students=students, lessons=len(sessions), status=status,
        schedule=[f"{days[day]} · {start:%H:%M}–{end:%H:%M}" for day, start, end in slots],
        first_date=sessions[0].starts_at.date() if sessions else None,
    )


class ClassOverviewService:
    def __init__(self, repository: ClassOverviewRepository):
        self.repo = repository

    def list_classes(self, assistant=None):
        now = clock.center_local_now()
        counts = self.repo.counts(now)
        sessions = defaultdict(list)
        for row in self.repo.sessions():
            sessions[row.class_id].append(row)
        items = [describe(c, sessions[c.id], counts.get(c.id, 0), now) for c in self.repo.classes()
                 if assistant is None or c.assistant_id == assistant]
        # Lớp đang học lên đầu, lớp đã kết thúc xuống cuối.
        return sorted(items, key=lambda item: {"live": 0, "ended": 2}.get(item.status, 1))

    @staticmethod
    def _name_taken(classes, grade, title, now, exclude_id=None):
        key = " ".join(title.split()).casefold()
        return any(group.id != exclude_id and group.grade == grade and " ".join(group.name.split()).casefold() == key
                   and (group.ends_at is None or group.ends_at > now) for group in classes)

    def update(self, class_id: int, data: UpdateClass):
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            # Cùng khóa giáo viên như khi tạo lớp: hai lần đặt tên trùng chạy song song không cùng lọt qua kiểm tra.
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            # Khóa dòng lớp rồi mới đếm sĩ số: lượt xếp học sinh khóa học sinh rồi khóa lớp, nên phải chờ lượt này xong.
            classroom = self.repo.lock_class(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            now = clock.center_local_now()
            if classroom.ends_at is not None and classroom.ends_at <= now:
                raise ClassConflict("Lớp đã kết thúc, không sửa được.")
            title = " ".join(data.title.split())
            stored = " ".join(classroom.name.split())
            if stored == title and classroom.default_capacity == data.capacity:
                return  # Gửi lại đúng thay đổi đã lưu.
            if stored != " ".join(data.previous_title.split()) or classroom.default_capacity != data.previous_capacity:
                raise ClassConflict("Lớp vừa được sửa ở nơi khác. Tải lại trang để xem bản mới trước khi sửa tiếp.")
            if self._name_taken(self.repo.classes(), classroom.grade, title, now, exclude_id=classroom.id):
                raise ClassConflict("Tên lớp này đã có trong khối.")
            current = self.repo.active_count(classroom.id, now)
            if data.capacity < current:
                raise ClassConflict(f"Lớp đang có {current} học sinh; sĩ số tối đa không được nhỏ hơn số này.")
            classroom.name = title
            classroom.default_capacity = data.capacity

    def end(self, class_id: int) -> EndClassResult:
        """Kết thúc lớp ngay: hủy buổi chưa học, trả học sinh về Chưa xếp lớp. Điểm danh và điểm số giữ nguyên."""
        teachers = self.repo.teacher_ids()
        student_ids = self.repo.enrolled_ids(class_id, clock.center_local_now())
        with self.repo.transaction():
            # Thứ tự khóa: giáo viên (như dời, cho nghỉ buổi), học sinh rồi lớp (như xếp lớp), cuối cùng là buổi học.
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            students = self.repo.lock_students(student_ids)
            classroom = self.repo.lock_class(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            sessions = self.repo.lock_scheduled_sessions(class_id)
            now = clock.center_local_now()
            if classroom.ends_at is not None and classroom.ends_at <= now:
                return EndClassResult(cancelled_sessions=0, released_students=0, returned_transfers=0)  # Gửi lại.
            if any(row.starts_at <= now < row.ends_at for row in sessions):
                raise ClassConflict("Lớp đang có buổi học diễn ra. Chờ buổi học xong rồi kết thúc lớp.")
            upcoming = [row for row in sessions if row.starts_at > now]
            if any(self.repo.adjustments.has_attendance(row.id) for row in upcoming):
                raise ClassConflict("Có buổi sắp tới đã được điểm danh. Kiểm tra lại trước khi kết thúc lớp.")
            effective_at = now.replace(microsecond=0)
            if not self._release(class_id, students, effective_at, now):
                raise ClassConflict("Danh sách lớp vừa thay đổi. Hãy thử lại.")
            for row in upcoming:
                row.status = "cancelled"
            returned = self.repo.adjustments.release_transfers_into([row.id for row in upcoming], now)
            for student in students:
                self.repo.transfers.supersede_unfinished_temporary_transfers(student.user_id, now)
            classroom.ends_at = effective_at
            reassign_homework(self.repo.db, [s.user_id for s in students], None, now)
            refresh_lesson_deadlines(self.repo.db, [row.id for row in upcoming], now)
            return EndClassResult(cancelled_sessions=len(upcoming), released_students=len(students),
                                  returned_transfers=returned)

    def _release(self, class_id, students, ended_at, now) -> bool:
        enrollments = self.repo.lock_open_enrollments(class_id, now)
        if {row.student_id for row in enrollments} != {student.user_id for student in students}:
            return False  # Có em vào hoặc rời lớp giữa lúc đọc danh sách và lúc khóa.
        for row in enrollments:
            row.ends_at = max(row.starts_at, ended_at)
        for student in students:
            student.enrollment_version += 1
        return True

    def release_expired(self, *, on_committed: Callable[[], None] | None = None) -> int:
        """Lớp tự hết hạn theo ngày: trả học sinh về Chưa xếp lớp. Chạy lặp lại vô hại, trả số lớp đã xử lý.

        Lượt đổi buổi còn lại được giữ, vì em vẫn cần học nốt buổi đã đổi sang lớp khác.
        """
        released = 0
        for class_id in self.repo.expired_class_ids(clock.center_local_now()):
            student_ids = self.repo.enrolled_ids(class_id, clock.center_local_now())
            with self.repo.transaction():
                students = self.repo.lock_students(student_ids)
                classroom = self.repo.lock_class(class_id)
                sessions = self.repo.lock_scheduled_sessions(class_id)
                now = clock.center_local_now()
                if any(row.ends_at > now for row in sessions):
                    continue
                # Buổi cuối có thể đã dời ra sau ngày kết thúc; em vẫn thuộc lớp tới hết buổi đó.
                ended_at = max([classroom.ends_at, *(row.ends_at for row in sessions)])
                if not students or not self._release(class_id, students, ended_at, now):
                    continue
            released += 1
            if on_committed is not None:
                on_committed()
        return released

    def _require_free(self, times):
        occupied = self.repo.sessions(times[0][0], times[-1][1])
        index = 0
        for start, end in times:
            while index < len(occupied) and occupied[index].ends_at <= start:
                index += 1
            if index < len(occupied) and occupied[index].starts_at < end:
                raise ClassConflict(f"Trùng lịch dạy ngày {start:%d/%m/%Y} lúc {start:%H:%M}.")

    def add_sessions(self, class_id: int, data: WeeklySchedule) -> AddSessionsResult:
        """Nối thêm buổi vào cuối lịch của lớp. Ngày kết thúc lớp lùi theo nếu buổi mới ra sau ngày đó."""
        times = generate_times(data)
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            # Cùng thứ tự khóa với kết thúc lớp và dời buổi: giáo viên, lớp, rồi buổi học.
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            classroom = self.repo.lock_class(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            scheduled = self.repo.lock_scheduled_sessions(class_id)
            now = clock.center_local_now()
            if classroom.ends_at is not None and classroom.ends_at <= now:
                raise ClassConflict("Lớp đã kết thúc, không thêm buổi được.")
            if set(times) <= {(row.starts_at, row.ends_at) for row in scheduled}:
                return AddSessionsResult(added_sessions=0)  # Gửi lại đúng yêu cầu đã lưu.
            if times[0][0] <= now:
                raise InvalidSchedule("Buổi đầu tiên phải bắt đầu sau thời điểm hiện tại.")
            # Số buổi tăng theo thời gian nên buổi mới phải nằm sau buổi cuối đang có.
            last = max((row.ends_at for row in scheduled), default=None)
            if last is not None and times[0][0] < last:
                raise InvalidSchedule(f"Buổi mới phải sau buổi cuối của lớp ({last:%d/%m/%Y}).")
            self._require_free(times)
            self.repo.add_sessions(class_id, times, self.repo.last_teaching_week(class_id) + 1)
            closes_at = datetime.combine(times[-1][0].date(), time(23, 59, 59))
            if classroom.ends_at is not None and classroom.ends_at < closes_at:
                classroom.ends_at = closes_at
            attach_new_lessons(self.repo.db, classroom, now)
            return AddSessionsResult(added_sessions=len(times))

    def create(self, data: CreateClass):
        times = generate_times(data)
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            now = clock.center_local_now()
            if times[0][0] <= now:
                raise InvalidSchedule("Buổi đầu tiên phải bắt đầu sau thời điểm hiện tại.")
            title = " ".join(data.title.split())
            if self._name_taken(self.repo.classes(), data.grade, title, now):
                raise ClassConflict("Tên lớp này đã có trong khối.")
            self._require_free(times)
            # Allow placement immediately, even before the first class session.
            staff = self.repo.active_assistants()
            if data.assistant_id not in staff:
                raise InvalidSchedule("Chọn một trợ giảng đang hoạt động.")
            classroom = Class(assistant_id=data.assistant_id, assigned_at=now,
                              name=title, grade=data.grade, default_capacity=data.capacity,
                              starts_at=now.replace(microsecond=0),
                              ends_at=datetime.combine(data.last_date, time(23, 59, 59)) if data.last_date else None)
            self.repo.insert(classroom, times)
            return classroom.id
