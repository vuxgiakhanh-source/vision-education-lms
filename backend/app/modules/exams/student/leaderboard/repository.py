from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.modules.classes.repository import assigned_to_class, enrolled_when_opened


class LeaderboardRepository:
    def __init__(self, db: Session):
        self.db = db

    def eligible(self, student_ids, now):
        # A student added individually ranks with the class they were in when the exam opened, as in the grade book.
        return self.db.execute(
            select(ExamParticipant.student_id, Exam.id, Exam.title, Class.id.label("class_id"), Class.name.label("class_name"))
            .join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
            .outerjoin(ClassEnrollment, ExamParticipant.class_id.is_(None) & and_(*enrolled_when_opened()))
            .join(Class, Class.id == func.coalesce(ExamParticipant.class_id, ClassEnrollment.class_id))
            .where(ExamParticipant.student_id.in_(student_ids), Exam.kind == "exam",
                   Exam.status == "published", Exam.closes_at <= now, Exam.results_visible_at <= now)
            .order_by(Exam.closes_at.desc(), Exam.id.desc())
        ).all()

    def results(self, class_id, exam_ids):
        latest = (
            select(ExamAttempt.exam_id, ExamAttempt.student_id, func.max(ExamAttempt.attempt_no).label("attempt_no"))
            .join(ExamParticipant, (ExamParticipant.exam_id == ExamAttempt.exam_id)
                  & (ExamParticipant.student_id == ExamAttempt.student_id))
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .where(ExamAttempt.exam_id.in_(exam_ids), assigned_to_class(class_id))
            .group_by(ExamAttempt.exam_id, ExamAttempt.student_id)
            .subquery()
        )
        return self.db.execute(
            select(ExamAttempt.student_id, ExamAttempt.score, ExamAttempt.max_score,
                   ExamAttempt.started_at, ExamAttempt.submitted_at, ExamAttempt.deadline_at)
            .join(latest, (ExamAttempt.exam_id == latest.c.exam_id)
                  & (ExamAttempt.student_id == latest.c.student_id)
                  & (ExamAttempt.attempt_no == latest.c.attempt_no))
            .where(ExamAttempt.status.in_(("submitted", "auto_submitted")),
                   ExamAttempt.submitted_at.is_not(None), ExamAttempt.score.is_not(None), ExamAttempt.max_score > 0)
        ).all()
