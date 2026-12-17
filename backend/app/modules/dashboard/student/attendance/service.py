from datetime import datetime

from app.core import clock
from app.models.schedule import ClassSession
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.schedule.student.repository import ScheduleRepository

from .exceptions import StudentCheckInConflict
from .repository import StudentAttendanceRepository
from .schemas import AttendanceState, StudentAttendanceLesson, StudentAttendanceResponse, StudentAttendanceTotals


class StudentAttendanceService:
    def __init__(self, repository: StudentAttendanceRepository, schedule: ScheduleRepository,
                 attendance: TeacherAttendanceService):
        self.repository = repository
        self.schedule = schedule
        self.attendance = attendance

    def get_totals(self, student_id: int) -> StudentAttendanceTotals:
        present, absent = self.attendance.get_student_totals(student_id)
        return StudentAttendanceTotals(present=present, absent=absent)

    def _response(self, now: datetime, session: ClassSession | None = None, *, state: AttendanceState = "upcoming"):
        lesson = None if session is None else StudentAttendanceLesson(
            id=session.id, topic=session.topic, teaching_week=session.teaching_week,
            class_name=self.repository.get_class_name(session.class_id),
            starts_at=clock.to_center_iso(session.starts_at), ends_at=clock.to_center_iso(session.ends_at), state=state,
        )
        return StudentAttendanceResponse(server_now=clock.to_center_iso(now), lesson=lesson)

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
        if entry is not None and not entry.pending:
            return self._response(now, current, state="absent")
        if current.attendance_closed_at is not None:
            return self._response(now, current, state="closed")
        if current.starts_at <= now:
            return self._response(now, current, state="open")
        return self._response(now, current)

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
            if self.schedule.has_student_attended(student_id, session_id):
                return self._response(now, lesson, state="present")
            if now >= lesson.ends_at:
                raise StudentCheckInConflict("Buổi học chưa bắt đầu hoặc đã hết giờ điểm danh.")
            if self.repository.get_present_lesson(student_id, now) is not None:
                raise StudentCheckInConflict("Em đã được điểm danh ở buổi đang diễn ra.")
            if lesson.attendance_closed_at is not None:
                raise StudentCheckInConflict("Giáo viên đã chốt điểm danh buổi này.")
            assignment = self.schedule.get_first_unfinished_assignment(student_id=student_id, grade=grade, now=now, end_exclusive=True)
            if assignment is None or assignment.current.id != session_id:
                raise StudentCheckInConflict("Đây không còn là ca đang được xếp cho em.")
            entry = self.repository.get_roster_entry(session_id, student_id)
            if entry is not None and not entry.pending:
                raise StudentCheckInConflict("Giáo viên đã ghi Vắng. Em hãy nhờ giáo viên chỉnh lại điểm danh.")
            self.repository.record_presence(session_id, student_id, entry)
            return self._response(now, lesson, state="present")
