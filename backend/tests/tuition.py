from datetime import datetime, timedelta

from app.models.classroom import Class
from app.models.schedule import ClassSession, SessionAttendance
from app.models.tuition import TuitionRate


def billable_lesson(db, teacher, student, period, amount):
    start = datetime.fromisoformat(period) + timedelta(hours=8)
    group = Class(name="Toán 12", grade=12, starts_at=start)
    db.add(group)
    db.flush()
    end = start + timedelta(hours=2)
    lesson = ClassSession(class_id=group.id, topic="Đạo hàm", teaching_week=1, starts_at=start,
                          ends_at=end, attendance_closed_at=end)
    db.add(lesson)
    db.flush()
    rate = TuitionRate(teacher_id=teacher, scope="grade", target=12, kind="fixed",
                       value=amount, starts_on=start.date())
    db.add_all([rate, SessionAttendance(student_id=student, session_id=lesson.id)])
    db.flush()
    return group.id, lesson.id, rate.id
