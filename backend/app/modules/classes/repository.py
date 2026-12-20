from sqlalchemy import and_, exists, func, or_, select

from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.schedule import ClassSession
from app.models.student import Student


def class_ends_at():
    """Ngày hết hạn có thể sớm hơn giờ kết thúc của buổi cuối đã dời."""
    later_session_end = (
        select(func.max(ClassSession.ends_at))
        .where(ClassSession.class_id == Class.id, ClassSession.status == "scheduled",
               ClassSession.ends_at > Class.ends_at)
        .correlate(Class).scalar_subquery()
    )
    return func.coalesce(later_session_end, Class.ends_at)


def class_open_at(now):
    later_session = (select(ClassSession.id)
                     .where(ClassSession.class_id == Class.id, ClassSession.status == "scheduled",
                            ClassSession.ends_at > now)
                     .correlate(Class).exists())
    return or_(Class.ends_at.is_(None), Class.ends_at > now, later_session)


def senior_enrollment_open_at(now):
    """Ghi danh khối 12 hết hiệu lực ngay khi lớp và các buổi dời đã kết thúc."""
    return or_(Class.grade != 12, class_open_at(now))


def _enrolled_when_opened():
    return (ClassEnrollment.student_id == ExamParticipant.student_id, ClassEnrollment.starts_at <= Exam.opens_at,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > Exam.opens_at))


def assigned_to_class(class_id):
    """Bài giao riêng thuộc lớp em đang học lúc mở đề, không theo lớp hiện tại của em."""
    enrolled = exists().where(ClassEnrollment.class_id == class_id, *_enrolled_when_opened()).correlate(Exam, ExamParticipant)
    return or_(ExamParticipant.class_id == class_id, and_(ExamParticipant.class_id.is_(None), enrolled))


def must_take_exam():
    """Em phải làm bài nếu lúc mở đề còn học ở một lớp. Bài giao riêng thì chỉ cần chưa nghỉ học."""
    enrolled = exists().where(*_enrolled_when_opened()).correlate(Exam, ExamParticipant)
    studying = exists().where(Student.user_id == ExamParticipant.student_id,
                              or_(Student.withdrawn_at.is_(None), Student.withdrawn_at > Exam.opens_at)).correlate(Exam, ExamParticipant)
    return or_(and_(ExamParticipant.class_id.is_not(None), enrolled),
               and_(ExamParticipant.class_id.is_(None), studying))
