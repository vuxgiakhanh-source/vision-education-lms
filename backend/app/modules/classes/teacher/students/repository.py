from sqlalchemy import exists, or_, select, true
from sqlalchemy.orm import Session

from app.models.classroom import Class, ClassEnrollment
from app.models.student import Student
from app.models.user import User, student_phone
from app.modules.classes.repository import senior_enrollment_open_at
from app.modules.students.teacher.enrollment.repository import EnrollmentRepository


class ClassStudentsRepository:
    def __init__(self, db: Session):
        self.db = db
        self.enrollment = EnrollmentRepository(db)

    def transaction(self):
        return self.db.begin()

    def classroom(self, class_id, *, lock=False):
        return self.db.get(Class, class_id, with_for_update=lock)

    def lock_students(self, ids):
        return self.db.scalars(select(Student).join(User, User.id == Student.user_id).where(Student.user_id.in_(ids), User.is_active.is_(True))
                               .order_by(Student.user_id).with_for_update()).all()

    @staticmethod
    def _unplaced(now):
        return ~select(ClassEnrollment.id).join(Class, Class.id == ClassEnrollment.class_id).where(
            ClassEnrollment.student_id == Student.user_id,
            or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > now),
            senior_enrollment_open_at(now),
        ).exists()

    def unplaced_ids(self, ids, now):
        return set(self.db.scalars(select(Student.user_id).where(
            Student.user_id.in_(ids), self._unplaced(now),
        )))

    def candidates(self, grade, now):
        query = select(Student.user_id.label("student_id"), Student.enrollment_version.label("version"),
                       User.full_name, User.phone_number).join(User, Student.user_id == User.id).where(
            Student.grade == grade, User.is_active.is_(True), Student.withdrawn_at.is_(None), self._unplaced(now),
        ).order_by(User.full_name, User.id)
        return [dict(row) for row in self.db.execute(query).mappings()]

    def members(self, classroom, now):
        # Lớp đã kết thúc: giữ danh sách của lúc kết thúc để cô xem lại điểm danh và điểm số.
        ended = classroom.ends_at is not None and classroom.ends_at <= now
        still_in = ClassEnrollment.ends_at >= classroom.ends_at if ended else ClassEnrollment.ends_at > now
        active = exists().where(
            ClassEnrollment.student_id == Student.user_id, ClassEnrollment.class_id == classroom.id,
            ClassEnrollment.starts_at <= now, or_(ClassEnrollment.ends_at.is_(None), still_in),
            ClassEnrollment.starts_at < classroom.ends_at if ended else true(),
        )
        query = select(User.id, User.full_name, User.phone_number, Student.parent_phone, Student.school_name,
                       Student.date_of_birth, Student.grade, Student.withdrawn_at, Student.promoted_at).select_from(Student).join(User, Student.user_id == User.id)
        rows = self.db.execute(query.where(active).order_by(User.full_name, User.id)).mappings()
        return [dict(row, phone_number=student_phone(row["phone_number"]), _archived=row["grade"] != classroom.grade or bool(
                    ended and row["promoted_at"] and classroom.ends_at <= row["promoted_at"]
                ), classroom_id=classroom.id, classroom=classroom.name, classroom_grade=classroom.grade)
                for row in rows]
