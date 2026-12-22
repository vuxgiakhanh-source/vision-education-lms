from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import Row, func, or_, select
from sqlalchemy.orm import Session, SessionTransaction

from app.core.enums.user_role import UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_source import ExamSourceFile
from app.models.student import Student
from app.models.user import User
from app.modules.classes.repository import assigned_students
from app.core import clock


class ExamDraftRepository:
    def __init__(self, db: Session, assistant: int | None = None) -> None:
        self.assistant = assistant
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

    def lock_homework_students(self, class_ids):
        # Use a current read before any consistent read in the publish transaction. Temporary
        # transfers lock the same student rows first, so both operations see a consistent lesson.
        grades = select(Class.grade).where(Class.id.in_(class_ids))
        return self.db.scalars(select(Student.user_id).where(
            Student.grade.in_(grades), Student.withdrawn_at.is_(None),
        ).order_by(Student.user_id).with_for_update()).all()

    def practice_overlap(self, paper_id, students):
        # The publisher already holds the paper lock. Use a current read after any wait.
        return self.db.scalar(select(ExamParticipant.student_id)
            .join(Exam, Exam.id == ExamParticipant.exam_id)
            .where(Exam.paper_id == paper_id, Exam.kind == "practice", Exam.status == "published",
                   ExamParticipant.student_id.in_(students))
            .limit(1).with_for_update())

    def blocked_practice_source(self, paper_id, now):
        active = select(ExamAttempt.id).where(ExamAttempt.exam_id == Exam.id, ExamAttempt.status == "in_progress").exists()
        return self.db.scalar(select(Exam.id).where(
            Exam.paper_id == paper_id, Exam.kind != "practice", Exam.discarded_at.is_(None),
            or_(Exam.status == "draft", (Exam.status == "published") & or_(
                Exam.closes_at > now, Exam.results_visible_at.is_(None), Exam.results_visible_at > now, active,
            )),
        ).limit(1)) is not None

    def class_members_at(self, class_ids: list[int], at: datetime) -> Sequence[Row[int, int]]:
        """(học sinh, lớp) của các đăng ký còn hiệu lực tại thời điểm `at`, chỉ tài khoản đang hoạt động."""
        statement = (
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
        )
        if self.assistant is not None:
            statement = statement.join(Student, Student.user_id == User.id).where(
                Class.assistant_id == self.assistant, Class.starts_at <= at,
                User.role == UserRole.STUDENT, Student.withdrawn_at.is_(None),
            ).with_for_update(read=True)
        return self.db.execute(statement).all()

    def add_participants(self, exam_id: int, rows: list[tuple[int, str, int | None]], deadlines=None) -> None:
        for student_id, added_via, class_id in rows:
            lesson, due = deadlines[student_id] if deadlines else (None, None)
            self.db.add(ExamParticipant(exam_id=exam_id, student_id=student_id, added_via=added_via, class_id=class_id,
                                        homework_session_id=lesson, homework_due_at=due))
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
        if self.assistant is not None:
            statement = statement.where(Class.assistant_id == self.assistant, Class.starts_at <= at)
            if ids is not None:
                statement = statement.with_for_update(read=True)
        if ids is not None:
            statement = statement.where(Class.id.in_(ids))
        return self.db.execute(statement.order_by(Class.grade.desc(), Class.name, Class.id)).all()

    def audience_students(self, ids: list[int] | None = None) -> Sequence[Row[int, str]]:
        statement = (
            select(User.id, User.full_name)
            .join(Student, Student.user_id == User.id)
            .where(User.role == UserRole.STUDENT, User.is_active.is_(True))
        )
        if self.assistant is not None:
            scope = assigned_students(self.assistant, clock.center_local_now())
            if ids is not None:
                scope = scope.where(ClassEnrollment.student_id.in_(ids)).with_for_update(read=True)
                statement = statement.with_for_update(read=True)
            statement = statement.where(User.id.in_(scope), Student.withdrawn_at.is_(None))
        if ids is not None:
            statement = statement.where(User.id.in_(ids))
        return self.db.execute(statement.order_by(User.full_name, User.id)).all()

    def _active_drafts(self, teacher_id: int):
        return select(Exam).where(
            Exam.created_by == teacher_id,
            Exam.status == "draft",
            Exam.discarded_at.is_(None),
        )
