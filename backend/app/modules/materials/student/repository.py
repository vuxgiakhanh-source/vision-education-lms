from sqlalchemy import or_, select

from app.models.classroom import Class, ClassEnrollment
from app.models.material import GradeMaterial
from app.models.student import Student

from ..repository import MaterialRepository


class StudentMaterialRepository(MaterialRepository):
    def grades(self, student_ids: set[int]) -> dict[int, int]:
        query = select(Student.user_id, Student.grade).where(
            Student.user_id.in_(student_ids), Student.withdrawn_at.is_(None),
        )
        return dict(self.db.execute(query).all())

    def past_grade_windows(self, student_ids: set[int], now):
        query = select(Student.user_id, Class.grade, ClassEnrollment.starts_at, ClassEnrollment.ends_at).select_from(
            Student
        ).join(ClassEnrollment, ClassEnrollment.student_id == Student.user_id).join(
            Class, Class.id == ClassEnrollment.class_id
        ).where(
            Student.user_id.in_(student_ids), Student.withdrawn_at.is_(None), Class.grade < Student.grade,
            ClassEnrollment.ends_at <= now,
        )
        return self.db.execute(query).all()

    def visible_material(self, student_id: int, material_id: int, now) -> GradeMaterial | None:
        history = select(ClassEnrollment.id).join(Class, Class.id == ClassEnrollment.class_id).where(
            ClassEnrollment.student_id == Student.user_id,
            Class.grade == GradeMaterial.grade, Class.grade < Student.grade,
            ClassEnrollment.ends_at <= now,
            ClassEnrollment.starts_at <= GradeMaterial.created_at,
            GradeMaterial.created_at <= ClassEnrollment.ends_at,
        ).correlate(Student, GradeMaterial).exists()
        return self.db.scalar(select(GradeMaterial).join(Student, Student.user_id == student_id).where(
            Student.withdrawn_at.is_(None),
            GradeMaterial.id == material_id, or_(Student.grade == GradeMaterial.grade, history),
        ))
