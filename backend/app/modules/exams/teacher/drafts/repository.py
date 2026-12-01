from collections.abc import Sequence

from datetime import datetime

from sqlalchemy import Row, func, or_, select
from sqlalchemy.orm import Session, SessionTransaction

from app.core.enums.user_role import UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_source import ExamSourceFile
from app.models.student import Student
from app.models.user import User


class ExamDraftRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def add(self, exam: Exam) -> int:
        self.db.add(exam)
        self.db.flush()
        return exam.id

    def lock_owned_source(self, source_file_id: int, teacher_id: int) -> int | None:
        return self.db.scalar(
            select(ExamSourceFile.id)
            .where(
                ExamSourceFile.id == source_file_id,
                ExamSourceFile.owner_id == teacher_id,
                ExamSourceFile.kind.in_(("pdf", "docx")),
            )
            .with_for_update(read=True)
        )

    def list_drafts(self, teacher_id: int) -> Sequence[Exam]:
        return self.db.scalars(self._active_drafts(teacher_id).order_by(Exam.id.desc())).all()

    def get_draft(self, teacher_id: int, exam_id: int, *, for_update: bool = False) -> Exam | None:
        statement = select(Exam).where(Exam.id == exam_id, Exam.created_by == teacher_id, Exam.status == "draft")
        if for_update:
            statement = statement.with_for_update()
        return self.db.scalar(statement)

    def get_owned_exam(self, teacher_id: int, exam_id: int, *, for_update: bool = False) -> Exam | None:
        """Kỳ thi của giáo viên ở mọi trạng thái (nháp, đã phát hành), dùng cho phát hành lặp lại an toàn."""
        statement = select(Exam).where(Exam.id == exam_id, Exam.created_by == teacher_id)
        if for_update:
            statement = statement.with_for_update()
        return self.db.scalar(statement.execution_options(populate_existing=True))

    def class_members_at(self, class_ids: list[int], at: datetime) -> Sequence[Row[int, int]]:
        """(học sinh, lớp) của các đăng ký còn hiệu lực tại thời điểm `at`, chỉ tài khoản đang hoạt động."""
        return self.db.execute(
            select(ClassEnrollment.student_id, ClassEnrollment.class_id)
            .join(Class, Class.id == ClassEnrollment.class_id)
            .join(User, User.id == ClassEnrollment.student_id)
            .where(
                ClassEnrollment.class_id.in_(class_ids),
                or_(Class.ends_at.is_(None), Class.ends_at > at),
                ClassEnrollment.starts_at <= at,
                or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > at),
                User.is_active.is_(True),
            )
            .order_by(ClassEnrollment.class_id, ClassEnrollment.student_id)
        ).all()

    def add_participants(self, exam_id: int, rows: list[tuple[int, str, int | None]]) -> None:
        for student_id, added_via, class_id in rows:
            self.db.add(ExamParticipant(exam_id=exam_id, student_id=student_id, added_via=added_via, class_id=class_id))
        self.db.flush()

    def count_participants(self, exam_id: int) -> int:
        return self.db.scalar(
            select(func.count()).select_from(ExamParticipant).where(ExamParticipant.exam_id == exam_id)
        ) or 0

    def get_by_autosave_key(self, teacher_id: int, key: str) -> Exam | None:
        return self.db.scalar(select(Exam).where(Exam.created_by == teacher_id, Exam.autosave_key == key))

    def audience_classes(self, at: datetime, ids: list[int] | None = None) -> Sequence[Row[int, str, int]]:
        """Lớp 10-12 chưa kết thúc tại `at`. Lớp đã kết thúc không còn học sinh để giao bài."""
        statement = select(Class.id, Class.name, Class.grade).where(
            Class.grade.in_((10, 11, 12)), or_(Class.ends_at.is_(None), Class.ends_at > at)
        )
        if ids is not None:
            statement = statement.where(Class.id.in_(ids))
        return self.db.execute(statement.order_by(Class.grade.desc(), Class.name, Class.id)).all()

    def audience_students(self, ids: list[int] | None = None) -> Sequence[Row[int, str]]:
        statement = (
            select(User.id, User.full_name)
            .join(Student, Student.user_id == User.id)
            .where(User.role == UserRole.STUDENT, User.is_active.is_(True))
        )
        if ids is not None:
            statement = statement.where(User.id.in_(ids))
        return self.db.execute(statement.order_by(User.full_name, User.id)).all()

    def _active_drafts(self, teacher_id: int):
        return select(Exam).where(
            Exam.created_by == teacher_id,
            Exam.status == "draft",
            Exam.discarded_at.is_(None),
        )
