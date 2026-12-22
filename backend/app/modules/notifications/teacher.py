"""Teacher notices use shared schedules and rosters, but privately owned exams and results."""
from collections import Counter, defaultdict
from datetime import timedelta
from hashlib import sha256

from sqlalchemy import func, select

from app.core import clock
from app.core.enums.user_role import UserRole
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt, ExamLateSubmission
from app.models.notification import Notification
from app.models.schedule import ClassSession
from app.models.user import User
from app.modules.classes.teacher.attendance.repository import (
    TeacherAttendanceRepository,
)
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.exams.domain.integrity import FLAGGED, assess
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository
from app.modules.students.teacher.attention import reminder_key
from app.modules.students.teacher.directory.repository import StudentDirectoryRepository
from app.modules.students.teacher.directory.service import StudentDirectoryService
from app.modules.students.teacher.results.repository import StudentResultsRepository
from app.modules.students.teacher.results.service import StudentResultsService

from .repository import NotificationRepository


def transfer_changed(db, students, source, target, *, permanent=False):
    if not students:
        return
    repo = NotificationRepository(db)
    staff = repo.staff()
    if permanent:
        owner = target.assistant_id
    else:
        lesson = ShiftRepository(db).by_id([target.id]).get(target.id)
        owner = lesson.owner if lesson else None
    teachers = [uid for uid, role in staff.items() if role == UserRole.TEACHER or uid == owner]
    messages = []
    for uid, name in db.execute(select(User.id, User.full_name).where(User.id.in_(students)).order_by(User.id)):
        if permanent:
            title = "Đổi ca cố định"
            body = f"{name} chuyển từ lớp {source.name} sang lớp {target.name}."
            href = f"/teacher-students?q=HS{uid}"
        else:
            title = "Đổi ca tạm thời"
            old = f"từ {source.starts_at:%H:%M ngày %d/%m} " if source else ""
            body = f"{name} chuyển {old}sang ca {target.starts_at:%H:%M ngày %d/%m}."
            if source is None:
                body = f"{name} đã xác nhận lại ca {target.starts_at:%H:%M ngày %d/%m}."
            href = f"/teacher-schedule?session={target.id}&date={target.starts_at:%Y-%m-%d}"
        messages.extend((tid, "schedule", title, body, href, None) for tid in teachers)
    repo.teacher_messages(messages, clock.center_local_now())


def automatic_results(db, exam, now):
    NotificationRepository(db).teacher_messages([
        (exam.created_by, "monitor", "Đã công bố kết quả theo lịch", exam.title or "Kỳ thi",
         f"/teacher-exams/{exam.id}?tab=results", f"auto-results:{exam.id}")
    ], now)


def _group_key(kind, exam_id, members):
    version = sha256(",".join(map(str, sorted(members))).encode()).hexdigest()
    return f"{kind}:{exam_id}:{version}"


def _exam_messages(db, now, until):
    pending = defaultdict(list)
    late = (select(ExamAttempt.exam_id, ExamLateSubmission.id)
            .join(ExamLateSubmission, ExamLateSubmission.attempt_id == ExamAttempt.id)
            .where(ExamLateSubmission.decision == "pending", ExamAttempt.status != "in_progress"))
    for exam_id, late_id in db.execute(late):
        pending[exam_id].append(late_id)
    exams = db.scalars(select(Exam).where(
        Exam.status == "published", Exam.kind != "practice", Exam.opens_at <= until,
        (Exam.closes_at >= now - timedelta(days=1)) | Exam.id.in_(pending),
    )).all()
    if not exams:
        return
    ids = [exam.id for exam in exams]
    totals = dict(db.execute(select(ExamParticipant.exam_id, func.count())
                             .where(ExamParticipant.exam_id.in_(ids)).group_by(ExamParticipant.exam_id)).all())
    latest = select(ExamAttempt.exam_id, ExamAttempt.student_id, func.max(ExamAttempt.attempt_no).label("last")).where(
        ExamAttempt.exam_id.in_(ids)).group_by(ExamAttempt.exam_id, ExamAttempt.student_id).subquery()
    a = ExamAttempt
    attempts = db.execute(select(a.exam_id, a.id, a.status, a.away_count, a.away_ms, a.fullscreen_exit_count, a.offline_count)
                          .join(latest, (latest.c.exam_id == a.exam_id) & (latest.c.student_id == a.student_id)
                                & (latest.c.last == a.attempt_no)))
    active, submitted, flags = Counter(), Counter(), defaultdict(list)
    for eid, attempt_id, status, away, ms, exits, offline in attempts:
        if status == "in_progress":
            active[eid] += 1
        else:
            submitted[eid] += 1
        if assess(away_count=away, away_ms=ms, fullscreen_exit_count=exits, offline_count=offline).status == FLAGGED:
            flags[eid].append(attempt_id)
    for exam in exams:
        eid, teacher = exam.id, exam.created_by
        name = exam.title or "Kỳ thi"
        link = f"/teacher-exams/{eid}"
        results = link + "?tab=results"
        if exam.kind == "exam" and now < exam.opens_at:
            yield (teacher, "monitor", "Sắp đến giờ thi", f"{name} · Mở lúc {exam.opens_at:%H:%M ngày %d/%m}.",
                   link, f"opening:{eid}:{exam.opens_at.isoformat()}")
        if exam.kind == "exam" and now - timedelta(days=1) <= exam.closes_at <= now and not active[eid]:
            yield (teacher, "monitor", "Kỳ thi đã kết thúc", f"{name} · {submitted[eid]}/{totals.get(eid, 0)} học sinh đã nộp bài.",
                   results, f"ended:{eid}")
        if pending.get(eid):
            yield (teacher, "monitor", "Bài nộp muộn chờ duyệt", f"{name} · {len(pending[eid])} bài chờ cô duyệt.",
                   results, _group_key("late", eid, pending[eid]))
        if flags[eid]:
            yield (teacher, "integrity", "Cần xem lại giám sát thi", f"{name} · {len(flags[eid])} học sinh có dấu hiệu bất thường.",
                   link, _group_key("flagged", eid, flags[eid]))


def _attention_messages(db, teachers, now):
    sent = set(db.execute(select(Notification.user_id, Notification.topic).where(Notification.topic.like("coach:%"))))
    for teacher, role in teachers.items():
        assistant = teacher if role == UserRole.TEACHING_ASSISTANT else None
        attendance = TeacherAttendanceService(TeacherAttendanceRepository(db, assistant), TemporaryTransferRepository(db))
        directory = StudentDirectoryService(StudentDirectoryRepository(db, assistant), attendance,
                                            StudentResultsService(StudentResultsRepository(db)))
        for row in directory.directory(teacher, now=now):
            if row["withdrawn_at"] or row["finished"]:
                continue
            student, name, summary = row["id"], row["full_name"], row["attendance"]
            reasons = [
                ("s", row["score_episode"], row["recovered_score"], "có 2 bài liên tiếp dưới 7 điểm", "đạt từ 7 điểm trong 2 bài liên tiếp"),
                ("a", summary and summary.absence_episode, summary and summary.recovered_absence,
                 "vắng 2 buổi liên tiếp", "đi học đủ 2 buổi liên tiếp"),
            ]
            href = f"/teacher-students?q=HS{student}"
            for kind, episode, recovered, issue, improvement in reasons:
                if episode is not None:
                    key = reminder_key(teacher, student, kind, episode)
                    yield (teacher, "directory", "Học sinh cần chú ý", f"{name} {issue}.", href, f"alert:{key}")
                elif recovered is not None:
                    key = reminder_key(teacher, student, kind, recovered)
                    if (student, key) in sent:
                        yield (teacher, "directory", "Học sinh đã tiến bộ", f"{name} đã {improvement} sau khi được nhắc.",
                               href, f"progress:{key}")


def due_teacher_notices(db, now, *, exam_only=False):
    repo = NotificationRepository(db)
    teachers = repo.staff()
    if not teachers:
        return
    until = now + timedelta(minutes=30)
    repo.sync_exam_groups(list(_exam_messages(db, now, until)), list(teachers), now)
    if exam_only:
        return
    messages = []
    for lesson in ShiftRepository(db).sessions(ClassSession.starts_at > now, ClassSession.starts_at <= until):
        sid, name, start = lesson.id, lesson.name, lesson.starts_at
        messages.extend((teacher, "schedule", "Sắp đến giờ dạy", f"Lớp {name} bắt đầu lúc {start:%H:%M ngày %d/%m}.",
                         f"/teacher-schedule?session={sid}&date={start:%Y-%m-%d}", f"lesson:{sid}:{start.isoformat()}")
                        for teacher, role in teachers.items() if role == UserRole.TEACHER or teacher == lesson.owner)
    messages.extend(_attention_messages(db, teachers, now))
    repo.teacher_messages(messages, now)
