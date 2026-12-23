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
        """Em đang học mở được mọi tài liệu của trung tâm; em đã nghỉ học thì không."""
        return self.db.scalar(select(GradeMaterial).join(Student, Student.user_id == student_id).where(
            Student.withdrawn_at.is_(None), GradeMaterial.id == material_id,
        ))
