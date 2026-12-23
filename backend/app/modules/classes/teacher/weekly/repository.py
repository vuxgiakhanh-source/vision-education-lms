from sqlalchemy import or_, select

from app.models.assistant_shift import AssistantShift, ShiftRequest
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import ExamParticipant
from app.models.payroll import WorkDecision
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance, SessionAttendanceNote
from app.models.score_form import ScoreForm
from app.models.tuition import TuitionRate
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.student import assignments, schedule_link
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository
from app.modules.schedule.student.weekly.repository import WeeklyScheduleRepository

from ..overview.repository import ClassOverviewRepository


class WeeklyRepository(ClassOverviewRepository):
    def snapshot(self, cid, lock):
        if lock:
            return self.lock_class(cid), self.numbered_sessions(cid)
        classroom = self.db.get(Class, cid)
        rows = self.db.scalars(select(ClassSession).where(
            ClassSession.class_id == cid, ClassSession.teaching_week.is_not(None)
        ).order_by(ClassSession.id)).all()
        return classroom, rows

    def overlaps(self, first, last, excluded):
        return self.db.execute(select(ClassSession.starts_at, ClassSession.ends_at, Class.name)
            .join(Class, Class.id == ClassSession.class_id)
            .where(ClassSession.status == "scheduled", ClassSession.id.not_in(excluded),
                   ClassSession.starts_at < last, ClassSession.ends_at > first)
            .order_by(ClassSession.starts_at)).all()

    def protected(self, affected, removed):
        def found(column, ids, *conditions):
            return bool(ids) and self.db.scalar(
                select(column).where(column.in_(ids), *conditions).limit(1)) is not None

        if any(found(model.session_id, affected) for model in (
                SessionAttendance, SessionAbsence, SessionAttendanceNote, WorkDecision)):
            return "Có buổi đã ghi điểm danh, ghi chú hoặc xác nhận công."
        if found(ScoreForm.session_id, removed) or found(ExamParticipant.homework_session_id, removed):
            return "Buổi cần bỏ đang gắn với phiếu điểm hoặc hạn bài tập."
        if found(TuitionRate.target, removed, TuitionRate.scope == "session"):
            return "Buổi cần bỏ đang có học phí riêng."
        if found(ClassEnrollment.entry_session_id, removed):
            return "Buổi cần bỏ là buổi đầu của học sinh chuyển lớp."
        if found(AssistantShift.session_id, removed):
            return "Buổi cần bỏ đang có phân công riêng."
        if removed and self.db.scalar(select(ShiftRequest.id).where(
                ShiftRequest.status.in_(("pending", "reconfirm")),
                or_(ShiftRequest.session_id.in_(removed), ShiftRequest.exchange_id.in_(removed))).limit(1)):
            return "Buổi cần bỏ đang có yêu cầu đổi ca."
        return None

    def recipients(self, ids, grade, now):
        if not ids:
            return {}, {}
        pupils = assignments(self.db, ids, now)
        students = set().union(*pupils.values())
        if students:
            weeks = dict(self.db.execute(select(ClassSession.id, ClassSession.teaching_week)
                         .where(ClassSession.id.in_(ids))).all())
            present = WeeklyScheduleRepository(self.db).presences(students, grade, ids, set(weeks.values()), now)
            completed = {(uid, week) for uid, _, week in present}
            for sid, users in pupils.items():
                pupils[sid] = {uid for uid in users if (uid, weeks[sid]) not in completed}
        staff = {row.id: row.owner for row in ShiftRepository(self.db).sessions(ClassSession.id.in_(ids))
                 if row.owner is not None}
        return pupils, staff

    def notify(self, students, staff, now):
        repo = NotificationRepository(self.db)
        for (start, body), ids in students.items():
            repo.student_messages(ids, "schedule", "Lịch học đã thay đổi", body, schedule_link(start), now)
        repo.teacher_messages([(uid, "schedule", "Lịch trợ giảng đã thay đổi", body,
                                f"/teacher-schedule?date={start:%Y-%m-%d}", None)
                               for uid, (start, body) in staff.items()], now)
