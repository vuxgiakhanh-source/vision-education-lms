from sqlalchemy import or_, select
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class, ClassEnrollment
from app.models.student import Student
from app.models.user import FORMER_STUDENT, User
from app.modules.classes.repository import senior_enrollment_open_at

from ..enrollment.repository import EnrollmentRepository


class StudentDirectoryRepository:
    def __init__(self, db: Session, assistant=None):
        self.db = db
        self.assistant = assistant

    def directory(self, now):
        current = (select(ClassEnrollment.id)
                   .join(Class, Class.id == ClassEnrollment.class_id)
                   .where(ClassEnrollment.student_id == Student.user_id, ClassEnrollment.starts_at <= now,
                          or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
                          senior_enrollment_open_at(now))
                   .order_by(ClassEnrollment.starts_at.desc(), ClassEnrollment.id.desc())
                   .correlate(Student).limit(1).scalar_subquery())
        enrollment = aliased(ClassEnrollment)
        query = (select(User.id, User.is_active, User.full_name, User.phone_number, Student.parent_phone,
                        User.access_version, Student.enrollment_version, Student.school_name, Student.date_of_birth, Student.grade, Student.withdrawn_at, Student.promoted_at,
                        Class.id.label("classroom_id"), Class.name.label("classroom"), Class.grade.label("classroom_grade"))
                 .select_from(Student).join(User, User.id == Student.user_id)
                 .outerjoin(enrollment, (enrollment.student_id == Student.user_id) & (enrollment.id == current))
                 .outerjoin(Class, Class.id == enrollment.class_id)
                 .where(~User.phone_number.startswith(FORMER_STUDENT)).order_by(User.id.desc()))
        if self.assistant is not None:
            query = query.where(Class.assistant_id == self.assistant)
        finished = EnrollmentRepository(self.db).finished_ids(now)
        return [dict(row, finished=row["id"] in finished) for row in self.db.execute(query).mappings()]
