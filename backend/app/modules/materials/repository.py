from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.exam_paper import ExamPaper
from app.models.material import DocumentFolderTree, GradeMaterial, TeacherFolderTree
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

    def folder_tree(self, *, lock=False):
        return self.db.get(DocumentFolderTree, 1, with_for_update=lock, populate_existing=True)

    def unassign_document(self, material_id: int):
        # Caller holds the material lock. Material rows are locked before the tree, never after.
        row = self.folder_tree(lock=True)
        if row is None or str(material_id) not in row.assignments:
            return
        # Keep the version: question papers compare it too. A tree saved from an older editor cannot put the
        # material back, because save_tree checks each material's grade after taking this lock.
        row.assignments = {key: target for key, target in row.assignments.items() if key != str(material_id)}

    def create_tree(self):
        tree = DocumentFolderTree(id=1, version=0, nodes=[], assignments={})
        self.db.add(tree)
        return tree

    def question_assignments(self, owner):
        row = self.db.get(TeacherFolderTree, (owner, "questions"))
        return row.assignments if row else {}

    def save_question_assignments(self, owner, assignments, version):
        row = self.db.get(TeacherFolderTree, (owner, "questions"))
        if not row:
            if not assignments:
                return
            row = TeacherFolderTree(teacher_id=owner, scope="questions", nodes=[])
            self.db.add(row)
        row.version = version
        row.assignments = assignments

    def used_folders(self, shared):
        # Only needed for destructive edits, while holding the shared tree lock.
        materials = self.item_grades(None, "documents")
        used = {target for key, target in shared.assignments.items() if key in materials}
        questions = set(self.db.scalars(select(TeacherQuestion.id)))
        for assignments in self.db.scalars(select(TeacherFolderTree.assignments).where(
            TeacherFolderTree.scope == "questions"
        )):
            used.update(target for key, target in assignments.items() if key in questions)
        for tags in self.db.scalars(select(ExamPaper.question_classification).where(
            ExamPaper.question_classification.is_not(None)
        )):
            for item in (tags or {}).values():
                used.update(item.get(key) for key in ("chapter_id", "knowledge_id", "type_id"))
        return used

    def item_grades(self, owner, scope):
        if scope == "documents":
            query = select(GradeMaterial.id, GradeMaterial.grade)
        else:
            query = select(TeacherQuestion.id, TeacherQuestion.grade).where(TeacherQuestion.teacher_id == owner)
        return {str(key): str(grade) for key, grade in self.db.execute(query)}
