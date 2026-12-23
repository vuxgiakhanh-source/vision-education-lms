from collections import defaultdict

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance, SessionAttendanceNote, SessionsTransfer
from app.models.payroll import WorkDecision
from app.models.score_form import ScoreForm
from app.models.student import Student
from app.models.user import User
from app.modules.classes.repository import class_open_at
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.student import assignments, schedule_link
from app.modules.schedule.student.repository import ScheduleRepository
from app.modules.schedule.student.weekly.repository import WeeklyScheduleRepository
from app.modules.schedule.student.permanent_transfers.repository import (
    PermanentTransferRepository,
)
from app.modules.sessions.teacher.repository import ScheduleAdjustmentRepository, TeachingSessionRepository
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository


class ClassOverviewRepository:
    def __init__(self, db: Session):
        self.db = db
        self.transfers = PermanentTransferRepository(db)
        self.adjustments = ScheduleAdjustmentRepository(db)

    def grade_lessons(self, grade, weeks, now):
        return TeachingSessionRepository(self.db).grade_lessons(grade, weeks, now)

    def transaction(self):
        return self.db.begin()

    def teacher_ids(self):
        # Finish this read before opening the write transaction. A nested SELECT
        # inside FOR UPDATE can establish a stale MySQL snapshot before the wait.
        with self.db.begin():
            return self.db.scalars(select(User.id).where(User.role.in_(TEACHING_STAFF))).all()

    def lock_schedule(self, teacher_ids):
        # Lock the same rows as move/swap in a consistent order.
        query = select(User.id).where(User.id.in_(teacher_ids)).order_by(User.id).with_for_update()
        return self.db.scalars(query).all()

    def assign_assistant(self, classroom, uid, now):
        ShiftRepository(self.db).assign(classroom, uid, now)

    def active_assistants(self):
        return self.db.scalars(select(User.id).where(User.role == UserRole.TEACHING_ASSISTANT,
                                                     User.is_active.is_(True))).all()

    def classes(self):
        return self.db.scalars(select(Class).order_by(Class.grade.desc(), Class.name, Class.id)).all()

    def lock_class(self, class_id):
        return self.db.scalar(select(Class).where(Class.id == class_id).with_for_update())

    def active_count(self, class_id, now):
        return self.db.scalar(select(func.count(func.distinct(ClassEnrollment.student_id))).where(
            ClassEnrollment.class_id == class_id, ClassEnrollment.starts_at <= now,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        ))

    def counts(self, now):
        query = select(ClassEnrollment.class_id, func.count(func.distinct(ClassEnrollment.student_id))).join(
            Class, Class.id == ClassEnrollment.class_id,
        ).where(
            ClassEnrollment.starts_at <= now,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now,
                # Lớp đã kết thúc giữ sĩ số của lúc kết thúc.
                and_(Class.ends_at <= now, ClassEnrollment.ends_at >= Class.ends_at)),
            # Lớp đã kết thúc không tính học sinh xếp vào sau giờ kết thúc.
            or_(Class.ends_at.is_(None), Class.ends_at > now, ClassEnrollment.starts_at < Class.ends_at),
        ).group_by(ClassEnrollment.class_id)
        return dict(self.db.execute(query).all())

    def sessions(self, start=None, end=None):
        query = select(ClassSession.class_id, ClassSession.starts_at, ClassSession.ends_at).where(
            ClassSession.status == "scheduled",
        )
        if start is not None:
            query = query.where(ClassSession.starts_at < end, ClassSession.ends_at > start)
        return self.db.execute(query.order_by(ClassSession.starts_at, ClassSession.id)).all()

    def _open_enrollments(self, class_id, now):
        return select(ClassEnrollment).where(
            ClassEnrollment.class_id == class_id,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        )

    def enrolled_ids(self, class_id, now):
        # Đọc trong transaction riêng, cùng lý do với teacher_ids().
        with self.db.begin():
            return {row.student_id for row in self.db.scalars(self._open_enrollments(class_id, now))}

    def lock_students(self, ids):
        return self.db.scalars(select(Student).where(Student.user_id.in_(ids))
                               .order_by(Student.user_id).with_for_update()).all()

    def lock_open_enrollments(self, class_id, now):
        return self.db.scalars(self._open_enrollments(class_id, now).with_for_update()).all()

    def numbered_sessions(self, class_id=None):
        query = select(ClassSession).where(ClassSession.teaching_week.is_not(None)).order_by(ClassSession.id)
        if class_id is None:
            return self.db.execute(query.with_only_columns(
                ClassSession.class_id, ClassSession.teaching_week, ClassSession.starts_at, ClassSession.status
            )).all()
        if class_id is not None:
            query = query.where(ClassSession.class_id == class_id).with_for_update()
        return self.db.scalars(query).all()

    def recorded_lessons(self, ids):
        if not ids:
            return False
        return self.db.scalar(select(or_(*(exists().where(model.session_id.in_(ids))
            for model in (SessionAttendance, SessionAbsence, SessionAttendanceNote, WorkDecision, ScoreForm)))))

    def has_transfers(self, ids):
        if not ids:
            return False
        t = SessionsTransfer
        return self.db.scalar(select(t.student_id).where(
            t.superseded_at.is_(None), t.replacement_sessions_id.is_not(None),
            t.original_session_id != t.replacement_sessions_id,
            or_(t.original_session_id.in_(ids), t.replacement_sessions_id.in_(ids)),
        ).limit(1).with_for_update()) is not None

    def lock_scheduled_sessions(self, class_id):
        return self.db.scalars(select(ClassSession).where(
            ClassSession.class_id == class_id, ClassSession.status == "scheduled",
        ).order_by(ClassSession.id).with_for_update()).all()

    def expired_class_ids(self, now):
        """Lớp đã qua ngày kết thúc mà còn học sinh. Lớp có buổi dời ra sau ngày đó thì chờ học xong."""
        with self.db.begin():
            return self.db.scalars(select(Class.id).where(
                Class.ends_at <= now,
                exists().where(ClassEnrollment.class_id == Class.id,
                               or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now)),
                ~exists().where(ClassSession.class_id == Class.id, ClassSession.status == "scheduled",
                                ClassSession.ends_at > now),
            ).order_by(Class.id)).all()

    def last_teaching_week(self, class_id):
        # Tính cả buổi đã nghỉ: số của buổi đó còn dành cho buổi bù.
        return self.db.scalar(select(func.max(ClassSession.teaching_week)).where(ClassSession.class_id == class_id)) or 0

    def insert(self, classroom, times):
        self.db.add(classroom)
        self.db.flush()
        lessons = self.add_sessions(classroom.id, times, 1)
        NotificationRepository(self.db).teacher_messages([
            (classroom.assistant_id, "schedule", "Bạn được phân công phụ trách lớp", classroom.name,
             "/teacher-schedule", None)
        ], classroom.assigned_at)
        return lessons

    def add_sessions(self, class_id, times, first_week, *, kind='weekly', request_id=None):
        lessons = [
            ClassSession(class_id=class_id, schedule_kind=kind, teaching_week=number, starts_at=start, ends_at=end,
                         topic="Chưa cập nhật nội dung", status="scheduled", request_id=request_id)
            for number, (start, end) in enumerate(times, first_week)
        ]
        self.db.add_all(lessons)
        return lessons

    def created_by_request(self, class_id: int, request_id: str) -> int:
        return self.db.scalar(select(func.count()).select_from(ClassSession).where(
            ClassSession.class_id == class_id, ClassSession.request_id == request_id)) or 0

    def notify_inserted_lesson(self, lesson, grade, body, now):
        sid = lesson.id
        key = f"inserted-lesson:{sid}"
        notices = NotificationRepository(self.db)
        students = assignments(self.db, [sid], now)[sid]
        if students:
            # The student's calendar hides a week already attended in another class.
            present = WeeklyScheduleRepository(self.db).presences(students, grade, [sid], [lesson.teaching_week], now)
            students.difference_update(uid for uid, _, _ in present)
            notices.student_messages(students, "schedule", "Có buổi học mới", body,
                                     schedule_link(lesson.starts_at), now, key)
        duty, = ShiftRepository(self.db).sessions(ClassSession.id == sid)
        if duty.owner is not None:
            link = f"/teacher-schedule?session={sid}&date={lesson.starts_at:%Y-%m-%d}"
            notices.teacher_messages([(duty.owner, "schedule", "Bạn phụ trách buổi học mới", body, link, key)], now)

    def end_roster(self, class_id, now):
        return self.db.execute(select(
            ClassEnrollment.id, ClassEnrollment.student_id, ClassEnrollment.starts_at,
            Student.enrollment_version, User.full_name, Student.grade, Student.withdrawn_at,
        ).join(Student, Student.user_id == ClassEnrollment.student_id)
          .join(User, User.id == Student.user_id)
          .where(ClassEnrollment.class_id == class_id,
                 or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now))
          .order_by(User.full_name, ClassEnrollment.id)).all()

    def end_preview_rows(self, class_id):
        group = self.db.get(Class, class_id)
        sessions = self.db.scalars(select(ClassSession).where(
            ClassSession.class_id == class_id, ClassSession.status == "scheduled"
        ).order_by(ClassSession.id)).all()
        return group, sessions

    def reserved_counts(self, target_ids, now):
        # New transfers have no fixed end date. Include seats already promised to future arrivals.
        return dict(self.db.execute(select(ClassEnrollment.class_id, func.count(ClassEnrollment.id))
                    .where(ClassEnrollment.class_id.in_(target_ids),
                           or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now))
                    .group_by(ClassEnrollment.class_id)).all())

    def other_active_enrollment(self, ids, source, now):
        return self.db.scalar(select(ClassEnrollment.id).join(Class).where(
            ClassEnrollment.student_id.in_(ids), ClassEnrollment.class_id != source,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
            class_open_at(now)).limit(1))

    def move_at_close(self, groups, grade, now):
        ids = [uid for members in groups.values() for uid in members]
        if not ids:
            return
        completed = ScheduleRepository(self.db).completed_weeks(ids, grade, now)
        for cid, members in sorted(groups.items()):
            sessions = sorted(self.lock_scheduled_sessions(cid), key=lambda r: (r.starts_at, r.id))
            for uid in members:
                progress = completed.get(uid) or 0
                first = next((r for r in sessions if r.ends_at > now and not r.attendance_closed_at
                              and (r.teaching_week or 0) > progress), None)
                self.db.add(ClassEnrollment(student_id=uid, class_id=cid, starts_at=now,
                            completed_through_teaching_week=progress, entry_session_id=first.id if first else None))
        self.db.flush()

    def open_enrollments_of(self, ids, now):
        return self.db.scalars(select(ClassEnrollment).where(
            ClassEnrollment.student_id.in_(ids),
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
        ).order_by(ClassEnrollment.id).with_for_update()).all()

    def closed_enrollments(self, class_id, ids, ended_at):
        return self.db.scalars(select(ClassEnrollment).where(
            ClassEnrollment.class_id == class_id, ClassEnrollment.student_id.in_(ids),
            ClassEnrollment.ends_at == ended_at,
        ).order_by(ClassEnrollment.id).with_for_update()).all()

    def attended_in(self, student_id, class_id, since):
        return self.db.scalar(select(SessionAttendance.student_id).join(
            ClassSession, ClassSession.id == SessionAttendance.session_id,
        ).where(SessionAttendance.student_id == student_id, ClassSession.class_id == class_id,
                ClassSession.starts_at >= since).limit(1)) is not None

    def ever_enrolled(self, class_id):
        return self.db.scalar(select(ClassEnrollment.id).where(ClassEnrollment.class_id == class_id).limit(1)) is not None

    def inactive_ids(self, ids):
        """Tài khoản bị khóa, gồm cả em đã được admin chuyển thành trợ giảng."""
        return set(self.db.scalars(select(User.id).where(User.id.in_(ids), User.is_active.is_(False))))

    def student_names(self, ids):
        return self.db.scalars(select(User.full_name).where(User.id.in_(ids)).order_by(User.full_name)).all()

    def lock_sessions(self, ids):
        return self.db.scalars(select(ClassSession).where(ClassSession.id.in_(ids))
                               .order_by(ClassSession.id).with_for_update()).all()

    def notify_restore(self, group, ids, now):
        NotificationRepository(self.db).student_messages(
            sorted(ids), "schedule", f"Lớp {group.name} đã được mở lại"[:100],
            "Cô đã mở lại lớp. Bạn tiếp tục học theo lịch của lớp.", "/student-schedule", now,
            f"class-restored:{group.id}:{now:%Y%m%d%H%M%S}")

    def notify_end(self, group, destinations, decisions, now):
        batches = defaultdict(list)
        for d in decisions:
            if d.target:
                body = f"Bạn được chuyển sang lớp {destinations[d.target].name}."
            elif d.outcome == "finished":
                body = "Bạn đã học xong chương trình của lớp. Tài khoản vẫn hoạt động."
            else:
                body = "Bạn đang chờ xếp lớp mới. Tài khoản vẫn hoạt động."
            batches[body].append(d.id)
        notices = NotificationRepository(self.db)
        for body, ids in batches.items():
            notices.student_messages(ids, "schedule", f"Lớp {group.name} đã kết thúc"[:100], body,
                                      "/student-schedule", now, f"class-ended:{group.id}:{now:%Y%m%d%H%M%S}")
