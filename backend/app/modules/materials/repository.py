from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.material import GradeMaterial, TeacherFolderTree
from app.models.question import TeacherQuestion


class MaterialRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def by_grade(self, grade: int):
        return self.db.scalars(select(GradeMaterial).where(GradeMaterial.grade == grade)
                               .order_by(GradeMaterial.updated_at.desc(), GradeMaterial.id.desc())).all()

    def get(self, material_id: int, *, lock: bool = False):
        return self.db.get(GradeMaterial, material_id, with_for_update=lock)

    def by_upload_id(self, upload_id: str):
        return self.db.scalar(select(GradeMaterial).where(GradeMaterial.upload_id == upload_id))

    def add(self, material: GradeMaterial):
        self.db.add(material)
        self.db.flush()

    def delete(self, material: GradeMaterial):
        self.db.delete(material)

    def folder_tree(self, owner, scope, lock=False):
        return self.db.get(TeacherFolderTree, (owner, scope), with_for_update=lock)

    def create_tree(self, owner, scope):
        tree = TeacherFolderTree(teacher_id=owner, scope=scope, version=0)
        self.db.add(tree)
        return tree

    def item_grades(self, owner, scope):
        if scope == "documents":
            query = select(GradeMaterial.id, GradeMaterial.grade)
        else:
            query = select(TeacherQuestion.id, TeacherQuestion.grade).where(TeacherQuestion.teacher_id == owner)
        return {str(key): str(grade) for key, grade in self.db.execute(query)}
