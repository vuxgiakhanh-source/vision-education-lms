from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.activity import record
from app.models.classroom import ClassEnrollment
from app.models.exam_attempt import ExamAttempt
from app.models.student import Student
from app.models.user import User
from app.modules.classes.teacher.students.repository import ClassStudentsRepository


class PromotionRepository:
    def __init__(self, db: Session):
        self.db = db
        self.students = ClassStudentsRepository(db)

    def transaction(self):
        return self.db.begin()

    def promotable_students(self, since):
        """Khối 12 không có khối kế tiếp: cô dùng Kết thúc lớp. Em vừa lên 12 vẫn hiện để cô hoàn tác nếu chuyển nhầm."""
        return self.db.execute(
            select(Student.user_id, User.full_name, User.phone_number, Student.grade, Student.enrollment_version,
                   Student.promoted_at)
            .join(User, User.id == Student.user_id)
            # Tài khoản bị khóa (kể cả em đã chuyển thành trợ giảng) không chuyển được: lượt chuyển sẽ bị từ chối cả nhóm.
            .where(Student.withdrawn_at.is_(None), User.is_active.is_(True),
                   or_(Student.grade < 12, Student.promoted_at > since))
            .order_by(Student.grade.desc(), User.full_name, Student.user_id)
        ).all()

    def lock_students(self, ids):
        return self.students.lock_students(ids)

    def unplaced_ids(self, ids, now):
        return self.students.unplaced_ids(ids, now)

    def used_new_grade(self, ids):
        """Em đã được xếp lớp hoặc đã làm bài thi sau lần chuyển khối gần nhất."""
        placed = select(ClassEnrollment.student_id).join(Student, Student.user_id == ClassEnrollment.student_id).where(
            ClassEnrollment.student_id.in_(ids), ClassEnrollment.starts_at >= Student.promoted_at)
        tested = select(ExamAttempt.student_id).join(Student, Student.user_id == ExamAttempt.student_id).where(
            ExamAttempt.student_id.in_(ids), ExamAttempt.started_at >= Student.promoted_at)
        return set(self.db.scalars(placed.union(tested)))

    def record(self, actor, action, student, before, after):
        record(self.db, actor, "teacher", "Chuyển khối", action, f"Học sinh #{student.user_id}", 200, None,
               {"Khối": [before, after]})
