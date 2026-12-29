"""Student bell events. Write using the business transaction, never from a refresh hint."""
import re
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import and_, or_, select

from app.core import clock
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.material import GradeMaterial
from app.models.notification import Notification
from app.models.schedule import ClassSession
from app.models.student import Student
from app.modules.classes.teacher.attendance.repository import (
    TeacherAttendanceRepository,
)
from app.modules.exams.attempts.repository import AttemptRepository

from .repository import NotificationRepository


def schedule_link(start):
    return f"/student-schedule?date={start:%Y-%m-%d}"


def schedule_notice(db, ids, title, body, start=None):
    NotificationRepository(db).student_messages(
        ids, "schedule", title, body, schedule_link(start) if start else "/student-schedule", clock.center_local_now(),
    )


def transfer_notice(db, ids, start):
    schedule_notice(db, ids, "Đã đổi ca học", f"Ca mới của em bắt đầu lúc {start:%H:%M ngày %d/%m}.", start)


def assignments(db, session_ids, now):
    groups = defaultdict(set)
    if session_ids:
        for sid, uid, _, _, current in TeacherAttendanceRepository(db).list_assignments(session_ids, now):
            if current == sid:
                groups[sid].add(uid)
    return groups


def schedule_changes(db, changes, now, *, postponed=False):
    # One message per learner even if the whole remaining course moved.
    recipients = assignments(db, list(changes), now)
    seen = set()
    for sid, (old, new) in sorted(changes.items(), key=lambda pair: pair[1][0]):
        ids = recipients[sid] - seen
        seen.update(ids)
        if postponed:
            title = "Nghỉ và dời lịch học"
            body = f"Buổi {old:%H:%M ngày %d/%m} dời sang {new:%H:%M ngày %d/%m}. Các buổi sau của lớp lùi một tuần."
        else:
            title = "Đổi lịch học"
            if old == new:
                body = f"Buổi {new:%H:%M ngày %d/%m} đã đổi giờ kết thúc. Em hãy xem lại lịch."
            else:
                body = f"{old:%H:%M ngày %d/%m} → {new:%H:%M ngày %d/%m}"
        schedule_notice(db, ids, title, body, new)


def _material_notice(file):
    """Tiêu đề, tên tệp, đường dẫn và khóa gộp của thông báo tài liệu. Lúc gửi và lúc gỡ dùng chung."""
    week = file.teaching_week
    link = "/student-materials"
    if week:
        link += f"?week={week}"
    elif file.is_reference:
        link += "?tab=reference"
    title = "Bài tập mới" if file.kind == "exercise" else "Tài liệu mới"
    if week:
        title += f" · Buổi {week}"
    # Đuôi tệp không giúp gì cho người đọc thông báo trên điện thoại.
    name = re.sub(r"\.(pdf|docx?|pptx?|xlsx?|png|jpe?g)$", "", file.name, flags=re.IGNORECASE)
    bucket = _material_bucket(file.created_at)
    key = f"files:{file.grade}:{week}:{file.kind}:{bucket.isoformat()}" if week else None
    return title, name, link, key


def _material_bucket(value):
    return value.replace(minute=value.minute // 10 * 10, second=0, microsecond=0)


def material_uploaded(db, file):
    recipients = db.scalars(select(Student.user_id).where(
        Student.grade == file.grade, Student.withdrawn_at.is_(None)))
    title, name, link, key = _material_notice(file)
    NotificationRepository(db).student_messages(
        recipients, "materials", title, name, link, file.created_at, key,
        grouped="Cô vừa đăng thêm nhiều tệp. Mở thư mục để xem." if key else None,
    )


def material_deleted(db, file):
    """Gỡ thông báo đã gửi để học sinh không mở tới tệp không còn. Gọi sau khi đã xóa tài liệu khỏi phiên."""
    _, name, _, key = _material_notice(file)
    # Tệp gửi lúc chưa gắn buổi rồi mới gắn vẫn còn thông báo riêng không có khóa.
    chosen = and_(Notification.created_at == file.created_at, Notification.body == name,
                  Notification.event_key.is_(None))
    if key:
        start = _material_bucket(file.created_at)
        remaining = db.scalar(select(GradeMaterial.id).where(
            GradeMaterial.grade == file.grade, GradeMaterial.teaching_week == file.teaching_week,
            GradeMaterial.kind == file.kind, GradeMaterial.created_at >= start,
            GradeMaterial.created_at < start + timedelta(minutes=10)).limit(1))
        if not remaining:  # Còn tệp khác trong đợt thì thông báo gộp vẫn đúng.
            chosen = or_(chosen, Notification.event_key == key)
    NotificationRepository(db).withdraw(select(Notification.id, Notification.user_id).join(
        Student, Student.user_id == Notification.user_id).where(
        Student.grade == file.grade, Notification.topic == "materials", chosen))


def grade_notice(db, sid, ids, *, edited=False):
    lesson = db.get(ClassSession, sid)
    NotificationRepository(db).student_messages(
        ids, "scores", "Điểm đã được điều chỉnh" if edited else "Có điểm mới",
        f"Điểm bài kiểm tra buổi {lesson.starts_at:%d/%m} đã được cập nhật.",
        f"/student-dashboard#sessions/score-{sid}", clock.center_local_now(),
    )


def exam_notice(db, exam, title, *, ids=None, detail="", key=None, results=False, now=None):
    if ids is None:
        ids = db.scalars(select(ExamParticipant.student_id).where(ExamParticipant.exam_id == exam.id))
    NotificationRepository(db).student_messages(
        ids, "scores" if results else "exams", title, (exam.title or "Bài thi") + detail,
        "/student-practice?source=teacher" if exam.kind == "practice" else f"/student-exams#exam-{exam.id}", now or clock.center_local_now(), f"{key}:{exam.id}" if key else None,
    )


def results_released(db, exam):
    if exam.status == "published":
        exam_notice(db, exam, "Đã công bố kết quả", key="results", results=True)


def due_notices(db, now):
    """The sweeper may restart or overlap. Unique keys include the scheduled instant."""
    repo = NotificationRepository(db)
    lessons = db.scalars(select(ClassSession).where(
        ClassSession.status == "scheduled", ClassSession.starts_at > now,
        ClassSession.starts_at <= now + timedelta(hours=1),
    )).all()
    groups = assignments(db, [s.id for s in lessons], now)
    for lesson in lessons:
        start = lesson.starts_at
        repo.student_messages(groups[lesson.id], "schedule", "Sắp đến giờ học",
                              f"Buổi học bắt đầu lúc {start:%H:%M ngày %d/%m}.", schedule_link(start),
                              now, f"lesson:{lesson.id}:{start.isoformat()}")
    exams = db.scalars(select(Exam).where(
        Exam.status == "published", Exam.kind != "practice", Exam.opens_at <= now + timedelta(minutes=30),
        Exam.closes_at >= now - timedelta(days=1),
    )).all()
    for exam in exams:
        opening = exam.kind == "exam" and now < exam.opens_at
        if opening or (exam.kind == "homework" and exam.opens_at <= now):
            submitted = select(ExamAttempt.student_id).where(
                ExamAttempt.exam_id == exam.id, ExamAttempt.status != "in_progress")
            by_time = {}
            for uid, due in db.execute(select(ExamParticipant.student_id, ExamParticipant.homework_due_at).where(
                    ExamParticipant.exam_id == exam.id, ExamParticipant.student_id.not_in(submitted))):
                moment = exam.opens_at if opening else due or exam.closes_at
                if opening or now < moment <= now + timedelta(hours=24):
                    by_time.setdefault(moment, []).append(uid)
            for moment, ids in by_time.items():
                exam_notice(db, exam, f"Sắp thi lúc {moment:%H:%M}" if opening else "Sắp hết hạn làm bài",
                            ids=ids, detail=f" · {moment:%d/%m}" if opening else f" · Hạn nộp lúc {moment:%H:%M ngày %d/%m}.",
                            key=f"{'opens' if opening else 'due'}:{moment.isoformat()}", now=now)
        if exam.show_correct_answers and exam.opens_at <= now and AttemptRepository(db).answers_can_be_released(
            exam.id, room_closed=now > exam.closes_at,
        ):
            ids = db.scalars(select(ExamAttempt.student_id).where(
                ExamAttempt.exam_id == exam.id, ExamAttempt.status != "in_progress"))
            exam_notice(db, exam, "Đã có đáp án", ids=ids, results=True, key="answers", now=now)
