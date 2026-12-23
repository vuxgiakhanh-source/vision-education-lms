from app.core.clock import center_local_now
from app.modules.exams.homework import reassign_homework
from app.modules.notifications.student import schedule_notice
from app.modules.schedule.student.exceptions import StudentGradeNotFoundException
from app.modules.schedule.student.permanent_transfers.schemas import (
    PermanentTransferOption,
)
from app.modules.schedule.student.permanent_transfers.service import (
    PermanentTransferService,
)
from app.modules.schedule.student.temporary_transfers.service import (
    TemporaryTransferService,
)

from .exceptions import EnrollmentConflict, EnrollmentForbidden
from .repository import EnrollmentRepository
from .schemas import EnrollmentChange, EnrollmentOptions


class EnrollmentService:
    def __init__(self, repository: EnrollmentRepository, assistant: int | None):
        self.assistant = assistant
        self.repo = repository
        self.permanent = PermanentTransferService(repository.classes, repository.schedule)
        self.temporary = TemporaryTransferService(repository.temporary, repository.schedule)

    def options(self, student_id: int) -> EnrollmentOptions:
        student = self.repo.student(student_id)
        if student is None:
            raise StudentGradeNotFoundException()
        now = center_local_now()
        if self.assistant is not None and not self.repo.manages_student(self.assistant, student_id, now):
            raise StudentGradeNotFoundException()
        permanent = self.permanent.get_options(student_id, now=now, assistant=self.assistant)
        temporary = None
        if permanent.current_class:
            temporary = self.temporary.get_options(student_id)
        elif student.withdrawn_at is None:
            targets = [c for c in self.repo.classes.list_target_classes(0, student.grade, now)
                       if c.starts_at <= now]
            counts = self.repo.classes.get_enrollment_counts([c.id for c in targets], now)
            permanent.options = [
                PermanentTransferOption(class_id=c.id, class_name=c.name,
                                        is_full=counts.get(c.id, 0) >= c.default_capacity, first_session=None)
                for c in targets
            ]
        if self.assistant is not None and temporary and temporary.source:
            source = temporary.source
            required = {source.original_session_id, source.current_session_id}
            ids = required.union(o.session_id for o in temporary.options)
            allowed = self.repo.temporary.managed_sessions(ids, self.assistant)
            if not required <= allowed:
                temporary = None
            else:
                temporary.options = [o for o in temporary.options if o.session_id in allowed]
        if self.assistant is not None:
            actions = []
            if permanent.options:
                actions.append("permanent")
            if temporary and temporary.options:
                actions.append("temporary")
            actions.append("leave")
        elif student.withdrawn_at is not None:
            actions = ["resume"]
        elif permanent.current_class:
            actions = ["permanent", "temporary", "leave", "withdraw"]
        else:
            actions = ["assign", "correct_grade", "withdraw"]
        return EnrollmentOptions(
            actions=actions,
            version=student.enrollment_version, grade=student.grade, withdrawn=student.withdrawn_at is not None,
            finished=bool(self.repo.finished_ids(now, student_id)),
            permanent=permanent, temporary=temporary,
            session_classes=self.repo.session_classes([o.session_id for o in temporary.options] if temporary else []),
        )

    def change(self, student_id: int, data: EnrollmentChange):
        if self.assistant is not None and data.action not in ("assign", "leave"):
            raise EnrollmentForbidden("Chỉ giáo viên được thay đổi trạng thái học hoặc khối.")
        with self.repo.transaction():
            student = self.repo.student(student_id, lock=True)
            if student is None:
                raise StudentGradeNotFoundException()
            if data.action in ("assign", "resume") and not self.repo.active_account(student_id):
                raise EnrollmentConflict("Mở khóa tài khoản học sinh trước khi cho học lại hoặc xếp lớp.")
            # The student row serializes changes for one student. Lock the class before
            # the first snapshot read, without taking gap locks for absent enrollments.
            assigning = data.action == "assign"
            target = self.repo.classes.lock_classes([data.class_id]).get(data.class_id) if assigning and data.class_id else None
            if self.assistant is not None and assigning and (not target or target.assistant_id != self.assistant):
                raise StudentGradeNotFoundException()
            rows = self.repo.enrollments(student_id, center_local_now(), lock=not assigning)
            now = center_local_now()
            current = rows[0] if rows else None
            if len(rows) > 1 or (current and current.starts_at > now):
                raise EnrollmentConflict("Có lịch xếp lớp khác. Hãy kiểm tra lại trước khi thay đổi.")
            if self.assistant is not None and not assigning:
                if not current or not self.repo.manages_class(self.assistant, current.class_id, now):
                    raise StudentGradeNotFoundException()
                now = center_local_now()
            # MySQL rounds DATETIME(0). A start rounded up can hide the last seat.
            effective_at = now.replace(microsecond=0)
            expired = None
            if current:
                ended_at = self.repo.classes.senior_class_end(current.class_id)
                if ended_at is not None and ended_at <= now:
                    expired = (current, ended_at)
                    current = None
            if (student.enrollment_version != data.version
                    or data.enrollment_id != (current.id if current else None)
                    or (current and current.ends_at and current.ends_at <= now)
                    or (student.withdrawn_at is not None) != (data.action == "resume")
                    or (data.action == "assign") != (data.class_id is not None)):
                raise EnrollmentConflict("Trạng thái đã thay đổi. Hãy tải lại hồ sơ.")
            if data.action == "assign":
                if (current or not target or target.grade != student.grade or target.starts_at > now
                        or (target.ends_at and target.ends_at <= now)):
                    raise EnrollmentConflict("Lớp không còn phù hợp.")
                counts = self.repo.classes.get_enrollment_counts([target.id], now)
                if counts.get(target.id, 0) >= target.default_capacity:
                    raise EnrollmentConflict("Lớp đã đủ sĩ số.")
                self.repo.assign(student, target, effective_at)
                reassign_homework(self.repo.db, [student_id], target.grade, now)
            elif data.action == "resume":
                student.withdrawn_at = None
            elif data.action == "correct_grade":
                if current:
                    raise EnrollmentConflict("Cho học sinh rời lớp trước khi sửa khối.")
                if expired:
                    enrollment, ended_at = expired
                    enrollment.ends_at = max(enrollment.starts_at, ended_at)
                # Sửa thông tin không thay đổi mốc tính năm học hoặc hạn chặn chuyển lại.
                student.grade = data.grade
            else:
                if current:
                    current.ends_at = max(current.starts_at, effective_at)
                elif data.action == "leave":
                    raise EnrollmentConflict("Học sinh chưa có lớp.")
                self.repo.classes.supersede_unfinished_temporary_transfers(student_id, now)
                if data.action == "withdraw":
                    if expired:
                        enrollment, ended_at = expired
                        enrollment.ends_at = max(enrollment.starts_at, ended_at)
                    student.withdrawn_at = effective_at
            if assigning:
                schedule_notice(self.repo.db, [student_id], "Cập nhật lớp học", f"Em đã được xếp vào lớp {target.name}.")
            elif current and data.action in ("withdraw", "leave"):
                reassign_homework(self.repo.db, [student_id], None, now)
                schedule_notice(self.repo.db, [student_id], "Cập nhật lớp học", "Em đã được đưa ra khỏi lớp hiện tại.")
            student.enrollment_version += 1
