from sqlalchemy import and_, exists, or_, select
from sqlalchemy.orm import Session, aliased

from app.modules.classes.score_forms.repository import forms_ready, posted_scores
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.modules.classes.teacher.students.repository import ClassStudentsRepository


def assigned_to_class(class_id):
    # A direct assignment follows enrollment at opening time, never the student's current class.
    enrolled = exists().where(
        ClassEnrollment.student_id == ExamParticipant.student_id,
        ClassEnrollment.class_id == class_id,
        ClassEnrollment.starts_at <= Exam.opens_at,
        or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > Exam.opens_at),
    )
    return or_(ExamParticipant.class_id == class_id, and_(ExamParticipant.class_id.is_(None), enrolled))


class ClassGradesRepository:
    def __init__(self, db: Session):
        self.db = db
        self.students = ClassStudentsRepository(db)

    def transaction(self):
        return self.db.begin()

    def classroom(self, class_id: int):
        return self.db.get(Class, class_id)

    def members(self, classroom, now):
        return self.students.members(classroom, now)

    def exams(self, teacher_id: int, class_id: int, now):
        """Kỳ thi đã mở của lớp, gồm cả bài giao riêng."""
        assigned = exists().where(ExamParticipant.exam_id == Exam.id, assigned_to_class(class_id))
        query = select(Exam.id, Exam.title, Exam.opens_at, Exam.closes_at).where(
            Exam.created_by == teacher_id, Exam.status == "published", Exam.opens_at <= now, assigned,
        ).order_by(Exam.opens_at, Exam.id)
        return self.db.execute(query).all()

    def posted(self, teacher_id, class_id):
        if not forms_ready(self.db):
            return []
        grades = posted_scores(teacher_id).subquery()
        return self.db.execute(select(grades).where(grades.c.class_id == class_id)
                               .order_by(grades.c.opens_at, grades.c.id.desc())).all()

    def participants(self, class_id: int, exam_ids: list[int], student_ids: list[int]) -> set[tuple[int, int]]:
        rows = self.db.execute(select(ExamParticipant.exam_id, ExamParticipant.student_id).join(Exam, Exam.id == ExamParticipant.exam_id).where(
            assigned_to_class(class_id),
            ExamParticipant.exam_id.in_(exam_ids), ExamParticipant.student_id.in_(student_ids),
        ))
        return {(row.exam_id, row.student_id) for row in rows}

    def latest_attempts(self, exam_ids: list[int], student_ids: list[int]):
        """Lượt có attempt_no lớn nhất của mỗi em trong mỗi kỳ thi: đó là lượt tính điểm."""
        newer = aliased(ExamAttempt)
        latest = ~exists().where(
            newer.exam_id == ExamAttempt.exam_id, newer.student_id == ExamAttempt.student_id,
            newer.attempt_no > ExamAttempt.attempt_no,
        )
        return self.db.execute(select(
            ExamAttempt.exam_id, ExamAttempt.student_id, ExamAttempt.status, ExamAttempt.submitted_at,
            ExamAttempt.score, ExamAttempt.max_score,
        ).where(ExamAttempt.exam_id.in_(exam_ids), ExamAttempt.student_id.in_(student_ids), latest)).all()
