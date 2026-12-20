from datetime import datetime
from typing import Any

from sqlalchemy import and_, or_, select, update, literal, tuple_
from sqlalchemy.engine import Row
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.practice import PracticeAttempt, PracticeQuestionEvent
from app.models.student import Student
from app.models.user import User


class StudentPracticeRepository:
    def __init__(self, db: Session):
        self.db = db

    def grade(self, student_id: int) -> int | None:
        return self.db.scalar(select(Student.grade).where(Student.user_id == student_id, Student.withdrawn_at.is_(None)))

    def teacher_papers(self, grade: int, now: datetime) -> list[tuple[int, str, str, Any, int | None]]:
        last_closed_at = _last_published(Exam.closes_at)
        rows = self.db.execute(
            select(ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.structure, _last_published(Exam.duration_minutes))
            .where(*_open_for_practice(grade, now))
            .order_by(last_closed_at.desc(), ExamPaper.id.desc())
        )
        return [tuple(row) for row in rows]

    def bank_papers(self, student_id: int, grade: int, now: datetime):
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.created_by,
                   ExamPaper.structure, ExamPaper.source_file_id)
            .where(or_(ExamPaper.created_by == student_id, and_(*_open_for_practice(grade, now))))
            .order_by(ExamPaper.id.desc())
        ).all()

    def bank_attempts(self, student_id: int):
        return self.db.execute(
            select(PracticeAttempt.paper_id, PracticeAttempt.submitted_at, PracticeAttempt.results, PracticeAttempt.answers)
            .where(PracticeAttempt.student_id == student_id, PracticeAttempt.status.in_(("submitted", "auto_submitted")))
            .order_by(PracticeAttempt.submitted_at, PracticeAttempt.id)
        )

    def question_events(self, student_id: int):
        return self.db.scalars(
            select(PracticeQuestionEvent).where(PracticeQuestionEvent.student_id == student_id)
            .order_by(PracticeQuestionEvent.id)
        )

    def question_event(self, student_id: int, client_key: str):
        return self.db.scalar(select(PracticeQuestionEvent).where(
            PracticeQuestionEvent.student_id == student_id, PracticeQuestionEvent.client_key == client_key,
        ))

    def chapter_labels(self, student_id: int):
        return self.db.execute(
            select(PracticeQuestionEvent.paper_id, PracticeQuestionEvent.question_id, PracticeQuestionEvent.data)
            .where(PracticeQuestionEvent.student_id == student_id, PracticeQuestionEvent.action == "tag")
            .order_by(PracticeQuestionEvent.id)
        )

    def personal_papers(self, student_id: int):
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.structure, literal(None))
            .where(ExamPaper.created_by == student_id, ExamPaper.visibility == "bank")
            .order_by(ExamPaper.id.desc())
        ).all()

    def remove_paper(self, student_id: int, paper_id: int) -> int:
        return self.db.execute(
            update(ExamPaper).where(ExamPaper.created_by == student_id, ExamPaper.id == paper_id,
                                    ExamPaper.visibility == "bank").values(visibility="private")
        ).rowcount

    def expired_attempts(self, student_id: int, cutoff: datetime):
        return self.db.scalars(
            select(PracticeAttempt).where(
                PracticeAttempt.student_id == student_id, PracticeAttempt.status == "in_progress",
                PracticeAttempt.deadline_at < cutoff,
            ).order_by(PracticeAttempt.id)
        ).all()

    def paper_statuses(self, student_id: int):
        return self.db.execute(
            select(PracticeAttempt.paper_id, PracticeAttempt.status).where(
                PracticeAttempt.student_id == student_id, PracticeAttempt.status != "cancelled",
            ).distinct()
        ).all()

    def history(self, student_id: int, grade: int, since: datetime, now: datetime):
        return self.db.execute(
            select(PracticeAttempt, ExamPaper.visibility).join(ExamPaper, ExamPaper.id == PracticeAttempt.paper_id)
            .where(
                PracticeAttempt.student_id == student_id,
                PracticeAttempt.status.in_(("submitted", "auto_submitted")),
                PracticeAttempt.submitted_at.between(since, now),
                or_(ExamPaper.created_by == student_id, and_(*_open_for_practice(grade, now))),
            )
            .order_by(PracticeAttempt.submitted_at.desc(), PracticeAttempt.id.desc())
        )

    def is_open(self, student_id: int, paper_id: int, grade: int, now: datetime) -> bool:
        return self.db.scalar(select(ExamPaper.id).where(ExamPaper.id == paper_id, _available(student_id, grade, now))) is not None

    def practice_paper(self, student_id: int, paper_id: int, grade: int, now: datetime) -> Row | None:
        """Đề để dựng phiếu (không có đáp án), kèm thời lượng của kỳ thi gốc. None nếu đề không mở cho em luyện."""
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.created_by, ExamPaper.title, ExamPaper.kind, ExamPaper.structure, ExamPaper.source_file_id,
                   ExamSourceFile.kind.label("source_kind"), _last_published(Exam.duration_minutes).label("duration"))
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(ExamPaper.id == paper_id, _available(student_id, grade, now))
        ).first()

    def paper_structure(self, paper_id: int) -> Row | None:
        return self.db.execute(
            select(ExamPaper.created_by, ExamPaper.kind, ExamPaper.title, ExamPaper.structure, ExamPaper.source_file_id,
                   ExamSourceFile.kind.label("source_kind"), ExamSourceFile.owner_id, ExamSourceFile.storage_path,
                   ExamSourceFile.sha256)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(ExamPaper.id == paper_id)
        ).first()

    def personal_key_for_update(self, student_id: int, paper_id: int):
        return self.db.scalar(
            select(ExamAnswerKey).join(ExamPaper, ExamPaper.id == ExamAnswerKey.paper_id)
            .where(ExamPaper.id == paper_id, ExamPaper.created_by == student_id)
            .with_for_update()
        )

    def latest_finished(self, student_id: int, paper_id: int):
        return self.db.scalar(
            select(PracticeAttempt).where(
                PracticeAttempt.student_id == student_id, PracticeAttempt.paper_id == paper_id,
                PracticeAttempt.status.in_(("submitted", "auto_submitted")),
            ).order_by(PracticeAttempt.submitted_at.desc(), PracticeAttempt.id.desc()).limit(1).with_for_update()
        )

    def latest_single(self, student_id: int, paper_id: int, qid: str):
        return self.db.scalar(
            select(PracticeQuestionEvent).where(
                PracticeQuestionEvent.student_id == student_id, PracticeQuestionEvent.paper_id == paper_id,
                PracticeQuestionEvent.question_id == qid, PracticeQuestionEvent.action == "answer",
            ).order_by(PracticeQuestionEvent.id.desc()).limit(1).with_for_update()
        )

    def grading_paper(self, paper_id: int):
        return self.db.execute(
            select(ExamPaper.created_by, ExamPaper.kind, ExamPaper.structure, ExamPaper.source_file_id,
                   ExamSourceFile.kind.label("source_kind"), ExamAnswerKey.key, ExamAnswerKey.version)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .outerjoin(ExamAnswerKey, ExamAnswerKey.paper_id == ExamPaper.id)
            .where(ExamPaper.id == paper_id)
        ).first()

    def answer_key(self, paper_id: int) -> Row | None:
        return self.db.execute(
            select(ExamAnswerKey.key, ExamAnswerKey.version).where(ExamAnswerKey.paper_id == paper_id)
        ).first()

    # ----- lượt luyện: mọi truy vấn đều lọc theo student_id -----
    # lock=True: đọc khóa (FOR SHARE) để thấy bản mới nhất đã commit. MySQL REPEATABLE READ đọc thường vẫn thấy ảnh
    # chụp đầu giao dịch, nên sau một UPDATE/INSERT thua tranh chấp phải đọc khóa mới thấy dòng của yêu cầu kia.
    def visible_attempts(self, pairs: set[tuple[int, int]], now: datetime):
        grade = select(Student.grade).where(
            Student.user_id == PracticeAttempt.student_id, Student.withdrawn_at.is_(None)
        ).correlate(PracticeAttempt).scalar_subquery()
        return self.db.execute(
            select(PracticeAttempt, ExamPaper.created_by, ExamPaper.kind, ExamPaper.structure,
                   ExamPaper.source_file_id, ExamSourceFile.kind.label("source_kind"))
            .join(ExamPaper, ExamPaper.id == PracticeAttempt.paper_id)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(tuple_(PracticeAttempt.student_id, PracticeAttempt.id).in_(pairs),
                   grade.is_not(None), _available(PracticeAttempt.student_id, grade, now))
        )

    def attempt_access(self, attempt_id: int, student_id: int, now: datetime):
        grade = select(Student.grade).where(
            Student.user_id == student_id, Student.withdrawn_at.is_(None)
        ).scalar_subquery()
        available = select(ExamPaper.id).where(
            ExamPaper.id == PracticeAttempt.paper_id, grade.is_not(None),
            _available(student_id, grade, now),
        ).exists()
        return self.db.execute(select(PracticeAttempt, available).where(
            PracticeAttempt.id == attempt_id, PracticeAttempt.student_id == student_id
        ).execution_options(populate_existing=True)).first()

    def attempt(self, attempt_id: int, student_id: int, *, lock: bool = False) -> PracticeAttempt | None:
        query = select(PracticeAttempt).where(PracticeAttempt.id == attempt_id, PracticeAttempt.student_id == student_id)
        return self.db.scalar(_maybe_locked(query, lock).execution_options(populate_existing=True))

    def open_attempt(self, student_id: int, paper_id: int, *, lock: bool = False) -> PracticeAttempt | None:
        query = select(PracticeAttempt).where(PracticeAttempt.student_id == student_id,
                                              PracticeAttempt.paper_id == paper_id, PracticeAttempt.status == "in_progress")
        return self.db.scalar(_maybe_locked(query, lock).execution_options(populate_existing=True))

    def add_attempt(self, attempt: PracticeAttempt) -> None:
        self.db.add(attempt)
        self.db.flush()

    def save_answers(self, attempt_id: int, student_id: int, base_version: int, answers: dict, accept_until: datetime) -> int:
        """Ghi khi còn đang làm, đúng phiên bản máy đang giữ và chưa quá hạn (accept_until = now - ân hạn)."""
        return self.db.execute(
            update(PracticeAttempt)
            .where(PracticeAttempt.id == attempt_id, PracticeAttempt.student_id == student_id,
                   PracticeAttempt.status == "in_progress", PracticeAttempt.answers_version == base_version,
                   PracticeAttempt.deadline_at >= accept_until)
            .values(answers=answers, answers_version=base_version + 1)
            .execution_options(synchronize_session=False)
        ).rowcount

    def finish(self, attempt_id: int, student_id: int, base_version: int, **values: Any) -> int:
        """Chốt lượt đúng một lần: chỉ dòng còn đang làm và chưa bị lưu đè từ lúc đọc mới đổi."""
        return self.db.execute(
            update(PracticeAttempt)
            .where(PracticeAttempt.id == attempt_id, PracticeAttempt.student_id == student_id,
                   PracticeAttempt.status == "in_progress", PracticeAttempt.answers_version == base_version)
            .values(open_key=None, **values)
            .execution_options(synchronize_session=False)
        ).rowcount

    def cancel_open(self, student_id: int, paper_id: int) -> int:
        return self.db.execute(
            update(PracticeAttempt)
            .where(PracticeAttempt.student_id == student_id, PracticeAttempt.paper_id == paper_id,
                   PracticeAttempt.status == "in_progress")
            .values(status="cancelled", open_key=None)
            .execution_options(synchronize_session=False)
        ).rowcount


def _maybe_locked(query, lock: bool):
    return query.with_for_update(read=True) if lock else query


def _last_published(column):
    """Giá trị của kỳ thi đã phát hành đóng gần nhất dùng đề (thời lượng luyện lấy theo kỳ thi gốc)."""
    return (
        select(column)
        .where(Exam.paper_id == ExamPaper.id, Exam.status == "published")
        .order_by(Exam.closes_at.desc(), Exam.id.desc())
        .limit(1)
        .scalar_subquery()
    )


def _available(student_id: int, grade: int, now: datetime):
    return or_(
        and_(ExamPaper.created_by == student_id, ExamPaper.visibility == "bank"),
        and_(*_open_for_practice(grade, now)),
    )


def _open_for_practice(grade: int, now: datetime) -> tuple:
    """Điều kiện đề của cô mở cho khối `grade` luyện: đề trong Kho, đã khóa, từng thi ở khối này và mọi kỳ thi dùng
    đề đã xong.

    "Xong" là đã đóng, đã công bố điểm và không còn lượt đang làm. Cô đang soạn kỳ thi mới với đề này cũng tính là
    chưa xong, để học sinh không luyện trước đề sắp thi. Kỳ thi đã hủy bỏ qua.
    """
    by_teacher = select(User.id).where(User.id == ExamPaper.created_by, User.role == UserRole.TEACHER).exists()
    used_by_grade = (
        select(Exam.id)
        .join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
        .join(Class, Class.id == ExamParticipant.class_id)
        .where(Exam.paper_id == ExamPaper.id, Exam.status == "published", Class.grade == grade)
        .exists()
    )
    in_progress = (
        select(ExamAttempt.id).where(ExamAttempt.exam_id == Exam.id, ExamAttempt.status == "in_progress").exists()
    )
    unfinished = (
        select(Exam.id)
        .where(
            Exam.paper_id == ExamPaper.id,
            or_(
                and_(Exam.status == "draft", Exam.discarded_at.is_(None)),
                and_(
                    Exam.status == "published",
                    or_(
                        Exam.closes_at > now,
                        Exam.results_visible_at.is_(None),
                        Exam.results_visible_at > now,
                        in_progress,
                    ),
                ),
            ),
        )
        .exists()
    )
    return (
        ExamPaper.visibility == "bank",
        ExamPaper.status == "locked",
        by_teacher,
        used_by_grade,
        ~unfinished,
    )
