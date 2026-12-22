from sqlalchemy import and_, exists, func, or_, select

from app.core.enums.user_role import UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.schedule import ClassSession
from app.models.student import Student
from app.models.user import User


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


def assigned_students(assistant_id, now):
    """Current teaching scope, independent of account-support permissions."""
    return (select(ClassEnrollment.student_id)
            .join(Class, Class.id == ClassEnrollment.class_id)
            .where(Class.assistant_id == assistant_id, class_open_at(now), Class.starts_at <= now,
                   ClassEnrollment.starts_at <= now,
                   or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now))
            .correlate(None))


def _enrolled_when_opened():
    return (ClassEnrollment.student_id == ExamParticipant.student_id, ClassEnrollment.starts_at <= Exam.opens_at,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > Exam.opens_at))


def assigned_to_class(class_id):
    """Bài giao riêng thuộc lớp em đang học lúc mở đề, không theo lớp hiện tại của em."""
    enrolled = exists().where(ClassEnrollment.class_id == class_id, *_enrolled_when_opened()).correlate(Exam, ExamParticipant)
    return or_(ExamParticipant.class_id == class_id, and_(ExamParticipant.class_id.is_(None), enrolled))


def can_read_class_scores(viewer_id, class_id):
    """Recheck the assignment in the score query, including after a role change."""
    assigned = exists().where(Class.id == class_id, Class.assistant_id == viewer_id).correlate(None)
    return exists().where(
        User.id == viewer_id, User.is_active.is_(True),
        or_(User.role == UserRole.TEACHER, and_(User.role == UserRole.TEACHING_ASSISTANT, assigned)),
    ).correlate(None)


def can_read_participant_scores(viewer_id):
    """Shared class results only. A direct assignment follows enrollment at opening."""
    enrolled = select(ClassEnrollment.class_id).where(*_enrolled_when_opened()).correlate(Exam, ExamParticipant)
    assigned = select(Class.id).where(Class.assistant_id == viewer_id).correlate(None)
    participant = ExamParticipant.class_id
    teacher = or_(Exam.created_by == viewer_id, participant.is_not(None), enrolled.exists())
    direct = enrolled.where(ClassEnrollment.class_id.in_(assigned)).exists()
    assistant = or_(participant.in_(assigned), and_(participant.is_(None), direct))
    return exists().where(
        User.id == viewer_id, User.is_active.is_(True),
        or_(and_(User.role == UserRole.TEACHER, teacher),
            and_(User.role == UserRole.TEACHING_ASSISTANT, assistant)),
    ).correlate(Exam, ExamParticipant)


def must_take_exam():
    """Em phải làm bài nếu lúc mở đề còn học ở một lớp. Bài giao riêng thì chỉ cần chưa nghỉ học."""
    enrolled = exists().where(*_enrolled_when_opened()).correlate(Exam, ExamParticipant)
    studying = exists().where(Student.user_id == ExamParticipant.student_id,
                              or_(Student.withdrawn_at.is_(None), Student.withdrawn_at > Exam.opens_at)).correlate(Exam, ExamParticipant)
    return or_(and_(ExamParticipant.class_id.is_not(None), enrolled),
               and_(ExamParticipant.class_id.is_(None), studying))
