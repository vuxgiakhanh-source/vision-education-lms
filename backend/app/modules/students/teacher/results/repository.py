from sqlalchemy import and_, exists, func, literal, or_, select
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.student import Student
from app.modules.classes.repository import can_read_participant_scores, must_take_exam
from app.modules.classes.score_forms.repository import forms_ready, posted_scores


class StudentResultsRepository:
    def __init__(self, db: Session):
        self.db = db

    def has_student(self, student_id: int) -> bool:
        return self.db.scalar(select(Student.user_id).where(Student.user_id == student_id)) is not None

    @staticmethod
    def _attempts(teacher_id: int):
        newer = aliased(ExamAttempt)
        latest = ~exists().where(
            newer.exam_id == ExamAttempt.exam_id, newer.student_id == ExamAttempt.student_id,
            newer.attempt_no > ExamAttempt.attempt_no,
        )
        current = and_(
            or_(Student.promoted_at.is_(None), ExamAttempt.started_at >= Student.promoted_at),
            or_(Class.grade.is_(None), Class.grade == Student.grade),
        )
        return select(
            current.label("current_grade"), Class.name.label("class_name"), Class.grade, Class.id.label("class_id"),
            ExamAttempt.student_id, ExamAttempt.score, ExamAttempt.max_score, latest.label("latest"),
        ).select_from(ExamAttempt).join(Exam, Exam.id == ExamAttempt.exam_id).join(
            ExamParticipant, and_(ExamParticipant.exam_id == Exam.id,
                                  ExamParticipant.student_id == ExamAttempt.student_id),
        ).join(Student, Student.user_id == ExamAttempt.student_id).outerjoin(
            Class, Class.id == ExamParticipant.class_id,
        ).where(can_read_participant_scores(teacher_id), Exam.status == "published", Exam.kind != "practice")

    def classroom_scores(self, teacher_id, student_id=None):
        if not forms_ready(self.db):
            return []
        grades = posted_scores(teacher_id).subquery()
        query = select(grades, literal(10).label("max_score"), Class.name.label("class_name"), Class.grade, and_(
            Class.grade == Student.grade,
            or_(Student.promoted_at.is_(None), grades.c.opens_at >= Student.promoted_at)
        ).label("current_grade")).join(Class, Class.id == grades.c.class_id).join(
            Student, Student.user_id == grades.c.student_id)
        if student_id is not None:
            query = query.where(grades.c.student_id == student_id)
        return self.db.execute(query)

    def missed_exams(self, teacher_id: int, now, student_id: int | None = None):
        """Kỳ thi đã đóng mà em không vào làm. Mỗi kỳ tính 0 điểm."""
        current = and_(
            or_(Student.promoted_at.is_(None), Exam.opens_at >= Student.promoted_at),
            or_(Class.grade.is_(None), Class.grade == Student.grade),
        )
        attempted = exists().where(ExamAttempt.exam_id == Exam.id, ExamAttempt.student_id == ExamParticipant.student_id)
        query = select(
            current.label("current_grade"), ExamParticipant.class_id, Class.name.label("class_name"), Class.grade,
            ExamParticipant.student_id, Exam.id.label("exam_id"), Exam.title, Exam.opens_at,
        ).select_from(ExamParticipant).join(Exam, Exam.id == ExamParticipant.exam_id).join(
            Student, Student.user_id == ExamParticipant.student_id,
        ).outerjoin(Class, Class.id == ExamParticipant.class_id).where(
            can_read_participant_scores(teacher_id), Exam.status == "published", Exam.kind != "practice",
            func.coalesce(ExamParticipant.homework_due_at, Exam.closes_at) <= now, ~attempted, must_take_exam(),
        )
        if student_id is not None:
            query = query.where(ExamParticipant.student_id == student_id)
        return self.db.execute(query).all()

    def scores(self, teacher_id: int):
        query = self._attempts(teacher_id).add_columns(
            Exam.id.label("exam_id"), ExamAttempt.started_at,
        ).where(
            ExamAttempt.status.in_(("submitted", "auto_submitted")), ExamAttempt.submitted_at.is_not(None),
        ).subquery()
        return self.db.execute(select(query).where(
            query.c.latest, query.c.score.is_not(None), query.c.max_score > 0,
        ))

    def history(self, teacher_id: int, student_id: int):
        query = self._attempts(teacher_id).add_columns(
            Exam.id.label("exam_id"), Exam.title, ExamAttempt.status, ExamAttempt.attempt_no,
            ExamAttempt.started_at, ExamAttempt.submitted_at,
        ).where(ExamAttempt.student_id == student_id).order_by(
            ExamAttempt.started_at.desc(), ExamAttempt.id.desc(),
        )
        return self.db.execute(query)
