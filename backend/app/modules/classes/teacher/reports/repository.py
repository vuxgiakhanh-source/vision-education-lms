from datetime import datetime

from sqlalchemy import extract, func, select, or_, and_
from sqlalchemy.orm import aliased

from app.models.classroom import Class, ClassEnrollment as Enrollment
from app.models.exam import Exam, ExamParticipant as Participant
from app.models.exam_attempt import ExamAttempt as Attempt
from app.models.student import Student
from app.models.schedule import ClassSession, SessionAttendanceNote
from app.modules.classes.teacher.grades.repository import assigned_to_class
from app.models.user import User
from app.modules.classes.score_forms.repository import forms_ready, posted_scores


class ReportRepository:
    def __init__(self, db):
        self.db = db

    def classroom(self, class_id):
        return self.db.get(Class, class_id)

    def teaching_weeks(self, class_ids=None):
        year = extract("year", ClassSession.starts_at)
        query = select(
            ClassSession.teaching_week.label("week"), func.min(ClassSession.starts_at).label("first"),
            func.max(ClassSession.starts_at).label("last"),
        ).where(ClassSession.status == "scheduled", ClassSession.teaching_week.is_not(None))
        if class_ids is not None:
            query = query.where(ClassSession.class_id.in_(class_ids))
        return self.db.execute(query.group_by(year, ClassSession.teaching_week).order_by(year.desc(), ClassSession.teaching_week)).mappings().all()

    def export_targets(self, week, year, class_ids=None):
        query = select(Class).order_by(Class.grade, Class.name, Class.id)
        if class_ids is not None:
            query = query.where(Class.id.in_(class_ids))
        if week is None:
            return [(row, None) for row in self.db.scalars(query)]
        return self.db.execute(query.add_columns(ClassSession).join(ClassSession).where(
            ClassSession.status == "scheduled", ClassSession.teaching_week == week,
            ClassSession.starts_at >= datetime(year, 1, 1), ClassSession.starts_at < datetime(year + 1, 1, 1)
        ).order_by(ClassSession.starts_at)).all()

    def lessons(self, class_id, start, end, session_id):
        query = select(ClassSession).where(ClassSession.class_id == class_id, ClassSession.status == 'scheduled')
        if session_id is not None:
            query = query.where(ClassSession.id == session_id)
        else:
            query = query.where(ClassSession.starts_at >= start, ClassSession.starts_at < end)
        return self.db.scalars(query.order_by(ClassSession.starts_at)).all()

    def student_notes(self, session_ids):
        note = SessionAttendanceNote
        return self.db.execute(select(note.session_id, note.student_id, User.full_name, note.note)
                               .join(User, User.id == note.student_id)
                               .where(note.session_id.in_(session_ids))
                               .order_by(note.session_id, User.full_name, note.student_id)).all()

    def members(self, start, end, class_id):
        query = select(Enrollment.student_id, User.full_name, Student.date_of_birth,
                       Enrollment.class_id, Enrollment.starts_at, Enrollment.ends_at).join(
            User, User.id == Enrollment.student_id).join(Student, Student.user_id == User.id).where(
            Enrollment.starts_at < end, or_(Enrollment.ends_at.is_(None), Enrollment.ends_at > start))
        query = query.where(Enrollment.class_id == class_id)
        return self.db.execute(query.order_by(Enrollment.starts_at, Enrollment.id)).all()

    def exams(self, teacher_id, start, end, class_id, session_id=None):
        # A direct assignment belongs to the class the student attended when the exam opened.
        newer = aliased(Attempt)
        query = select(Exam.id, Exam.title, Attempt.status, Exam.opens_at, Exam.closes_at, Participant.student_id,
                       Attempt.score, Attempt.max_score, Attempt.submitted_at).select_from(Exam).join(
            Participant, Participant.exam_id == Exam.id).outerjoin(Attempt, and_(
                Attempt.exam_id == Exam.id, Attempt.student_id == Participant.student_id,
                ~select(newer.id).where(newer.exam_id == Attempt.exam_id, newer.student_id == Attempt.student_id,
                                        newer.attempt_no > Attempt.attempt_no).exists()
            )).where(Exam.created_by == teacher_id, Exam.status == 'published',
                     Exam.opens_at >= start, Exam.opens_at < end)
        query = query.where(assigned_to_class(class_id))
        online = self.db.execute(query.order_by(Exam.opens_at, Exam.id)).all()
        if not forms_ready(self.db):
            return online
        forms = posted_scores(teacher_id).subquery()
        grades = select(forms).where(forms.c.class_id == class_id, forms.c.opens_at >= start, forms.c.opens_at < end)
        if session_id is not None:
            grades = grades.where(forms.c.session_id == session_id)
        return online + self.db.execute(grades.order_by(forms.c.opens_at, forms.c.id.desc())).all()

