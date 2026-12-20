from sqlalchemy import select

from app.models.material import GradeMaterial
from app.models.student import Student

from ..repository import MaterialRepository


class StudentMaterialRepository(MaterialRepository):
    def grades(self, student_ids: set[int]) -> dict[int, int]:
        query = select(Student.user_id, Student.grade).where(
            Student.user_id.in_(student_ids), Student.withdrawn_at.is_(None),
        )
        return dict(self.db.execute(query).all())

    def visible_material(self, student_id: int, material_id: int) -> GradeMaterial | None:
        return self.db.scalar(select(GradeMaterial).join(Student, Student.grade == GradeMaterial.grade)
                              .where(Student.user_id == student_id, Student.withdrawn_at.is_(None),
                                     GradeMaterial.id == material_id))
