from datetime import datetime

from app.core import clock
from app.models.schedule import ClassSession
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.schedule.student.repository import ScheduleRepository

from .exceptions import StudentCheckInConflict
from .repository import StudentAttendanceRepository
from .schemas import (
    AttendanceState,
    StudentAttendanceLesson,
    StudentAttendanceResponse,
    StudentAttendanceTotals,
)


class StudentAttendanceService:
    def __init__(self, repository: StudentAttendanceRepository, schedule: ScheduleRepository,
                 attendance: TeacherAttendanceService):
        self.repository = repository
        self.schedule = schedule
        self.attendance = attendance

    def get_totals(self, ids: set[int]) -> dict[int, StudentAttendanceTotals]:
        return {uid: StudentAttendanceTotals(present=present, absent=absent)
                for uid, (present, absent) in self.attendance.get_student_totals(ids).items()}

    def _response(self, now: datetime, session: ClassSession | None = None, *,
                  state: AttendanceState = "upcoming", class_info: tuple[str, int] | None = None):
        if session is None:
            return StudentAttendanceResponse(server_now=clock.to_center_iso(now), lesson=None)
        class_name, grade = class_info or self.repository.get_class_info(session.class_id)
        lesson = StudentAttendanceLesson(
            id=session.id, topic=session.topic, teaching_week=session.teaching_week,
            class_name=class_name, grade=grade,
            starts_at=clock.to_center_iso(session.starts_at), ends_at=clock.to_center_iso(session.ends_at), state=state,
        )
        return StudentAttendanceResponse(server_now=clock.to_center_iso(now), lesson=lesson)

    def current_group(self, ids):
        now = clock.center_local_now()
        result = {}
        for uid, lesson, name, grade in self.repository.present_lessons(ids, now):
            if uid not in result:
                result[uid] = self._response(now, lesson, state="present", class_info=(name, grade))
        remaining = set(ids).difference(result)
        if not remaining:
            return result
        rows = self.schedule.simple_assignments(remaining, now, end_exclusive=True)
        lessons = self.schedule.assignment_lessons(rows)
        absent = self.repository.confirmed_absences(remaining, list(lessons))
        for row in rows:
            if row.current_id is None:
                result[row.user_id] = self._response(now)
                continue
            lesson, name, grade = lessons[row.current_id]
            state = self._lesson_state(lesson, now, (row.user_id, lesson.id) in absent)
            result[row.user_id] = self._response(now, lesson, state=state, class_info=(name, grade))
        return result

    @staticmethod
    def _lesson_state(lesson, now, absent: bool) -> AttendanceState:
        if absent:
            return "absent"
        if lesson.attendance_closed_at is not None:
            return "closed"
        return "open" if lesson.starts_at <= now else "upcoming"

    def get_current(self, student_id: int) -> StudentAttendanceResponse:
        now = clock.center_local_now()
        grade = self.schedule.get_student_grade(student_id)
        if grade is None:
            return self._response(now)

        # The schedule skips finished weeks after a teacher or student records presence.
        attended = self.repository.get_present_lesson(student_id, now)
        if attended is not None:
            return self._response(now, attended, state="present")
        assignment = self.schedule.get_first_unfinished_assignment(student_id=student_id, grade=grade, now=now, end_exclusive=True)
        if assignment is None:
            return self._response(now)
        current = assignment.current
        entry = self.repository.get_roster_entry(current.id, student_id)
        state = self._lesson_state(current, now, entry is not None and not entry.pending)
        return self._response(now, current, state=state)

    def check_in_batch(self, ids: list[int], session_id: int) -> dict[int, StudentAttendanceResponse]:
        """Only new, unambiguous presences. Other requests run through check_in after commit."""
        with self.repository.transaction():
            locked = self.repository.lock_students(sorted(set(ids)))
            lesson = self.repository.lock_lesson(session_id)
            now = clock.center_local_now()
            if (not locked or lesson is None or lesson.status != "scheduled" or
                    lesson.attendance_closed_at is not None or not lesson.starts_at <= now < lesson.ends_at):
                return {}
            rows = self.repository.batch_assignments(locked, session_id, now)
            accepted = [uid for uid, assigned in rows if assigned == session_id]
            if not accepted:
                return {}
            self.repository.record_batch(session_id, accepted)
            result = self._response(now, lesson, state="present")
            return dict.fromkeys(accepted, result)

    def check_in(self, student_id: int, session_id: int) -> StudentAttendanceResponse:
        with self.repository.transaction():
            # Match the lock order used by temporary transfers and teacher attendance.
            grade = self.schedule.lock_student_grade(student_id)
            lesson = self.repository.lock_lesson(session_id)
            now = clock.center_local_now()
            if grade is None or lesson is None or lesson.status != "scheduled":
                raise StudentCheckInConflict("Không tìm thấy buổi học được xếp.")
            if now < lesson.starts_at:
                raise StudentCheckInConflict("Buổi học chưa bắt đầu hoặc đã hết giờ điểm danh.")
            name, class_grade, present, elsewhere, entry, has_progress = self.repository.check_in_state(
                student_id, lesson, now,
            )
            if present:
                return self._response(now, lesson, state="present", class_info=(name, class_grade))
            if now >= lesson.ends_at:
                raise StudentCheckInConflict("Buổi học chưa bắt đầu hoặc đã hết giờ điểm danh.")
            if elsewhere:
                raise StudentCheckInConflict("Em đã được điểm danh ở buổi đang diễn ra.")
            if lesson.attendance_closed_at is not None:
                raise StudentCheckInConflict("Giáo viên đã chốt điểm danh buổi này.")
            if self.schedule.check_in_session_id(student_id, grade, now, has_progress=has_progress) != session_id:
                raise StudentCheckInConflict("Đây không còn là ca đang được xếp cho em.")
            if entry is not None and not entry.pending:
                raise StudentCheckInConflict("Giáo viên đã ghi Vắng. Em hãy nhờ giáo viên chỉnh lại điểm danh.")
            self.repository.record_presence(session_id, student_id, entry)
            return self._response(now, lesson, state="present", class_info=(name, class_grade))
