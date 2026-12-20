from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.question import TeacherQuestion


class QuestionRepository:
    def __init__(self, db: Session):
        self.db = db

    def questions(self, owner):
        return self.db.scalars(select(TeacherQuestion).where(
            TeacherQuestion.teacher_id == owner
        ).order_by(TeacherQuestion.id)).all()

    def owned_question(self, owner, question_id):
        return self.db.scalar(select(TeacherQuestion).where(
            TeacherQuestion.id == question_id, TeacherQuestion.teacher_id == owner
        ))

    def selected(self, owner, ids):
        return self.db.scalars(select(TeacherQuestion).where(
            TeacherQuestion.teacher_id == owner, TeacherQuestion.id.in_(ids)
        )).all()

    def delete_version(self, owner, question_id, version):
        result = self.db.execute(delete(TeacherQuestion).where(
            TeacherQuestion.teacher_id == owner, TeacherQuestion.id == question_id,
            TeacherQuestion.version == version,
        ))
        self.db.commit()
        return result.rowcount == 1

    def write(self, owner, question_id, version, values):
        if version == 0:
            self.db.add(TeacherQuestion(id=question_id, teacher_id=owner, **values))
            try:
                self.db.commit()
            except IntegrityError:
                self.db.rollback()
                return False
            return True
        count = self.db.execute(update(TeacherQuestion).where(
            TeacherQuestion.id == question_id, TeacherQuestion.teacher_id == owner,
            TeacherQuestion.version == version
        ).values(**values)).rowcount
        self.db.commit()
        return count == 1
