from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class, ClassEnrollment as Enrollment
from app.models.exam import Exam, ExamParticipant as Participant
from app.models.exam_attempt import ExamAttempt as Attempt
from app.models.schedule import ClassSession as Lesson
from app.models.user import User
from app.modules.classes.repository import class_ends_at, class_open_at, must_take_exam
from app.modules.classes.score_forms.repository import forms_ready, posted_scores


class ArchiveRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def classes(self, now):
        end = class_ends_at().label('end')
        query = select(Class.id, Class.grade, Class.name, Class.starts_at, end)
        return self.db.execute(query.where(~class_open_at(now)).order_by(end.desc(), Class.id.desc())).all()

    def enrollments(self, ids):
        query = select(Enrollment.class_id, Enrollment.student_id, Enrollment.starts_at, Enrollment.ends_at, Enrollment.exit_kind,
                       User.full_name, User.phone_number).join(User, User.id == Enrollment.student_id)
        return self.db.execute(query.where(Enrollment.class_id.in_(ids)).order_by(User.full_name, User.id))

    def sessions(self, ids, now):
        return self.db.scalars(select(Lesson).where(
            Lesson.class_id.in_(ids), Lesson.status == "scheduled", Lesson.ends_at <= now))

    def scores(self, ids, teacher_id, now):
        # A direct assignment follows the enrollment at opening, even after promotion.
        enrollment = aliased(Enrollment)
        owner = func.coalesce(Participant.class_id, enrollment.class_id)
        candidate = aliased(Attempt)
        latest = select(candidate.id).where(
            candidate.exam_id == Participant.exam_id, candidate.student_id == Participant.student_id
        ).order_by(candidate.attempt_no.desc()).limit(1).correlate(Participant).scalar_subquery()
        query = select(owner.label("class_id"), Participant.student_id, Exam.id, Exam.title,
                       Exam.opens_at, func.coalesce(Participant.homework_due_at, Exam.closes_at).label("closes_at"),
                       Attempt.status, Attempt.submitted_at, Attempt.score, Attempt.max_score,
                       must_take_exam().label("must_take")).select_from(Participant).join(
            Exam, Exam.id == Participant.exam_id).outerjoin(enrollment, and_(
                Participant.class_id.is_(None), enrollment.student_id == Participant.student_id,
                enrollment.starts_at <= Exam.opens_at,
                or_(enrollment.ends_at.is_(None), enrollment.ends_at > Exam.opens_at),
            )).outerjoin(Attempt, Attempt.id == latest).where(
                Exam.status == "published", Exam.kind != "practice", Exam.opens_at <= now, owner.in_(ids))
        yield from self.db.execute(query)
        if forms_ready(self.db):
            posted = posted_scores(teacher_id, archive=True).subquery()
            yield from self.db.execute(select(posted).where(posted.c.class_id.in_(ids)))
