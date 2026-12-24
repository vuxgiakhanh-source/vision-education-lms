from datetime import datetime
from typing import Any

from sqlalchemy import and_, func, or_, select, tuple_, update
from sqlalchemy.engine import Row
from sqlalchemy.orm import Session

from app.core.enums.user_role import TEACHING_STAFF
from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey, ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.material import DocumentFolderTree
from app.modules.exams.teacher.exam_bank.repository import ExamBankRepository
from app.models.practice import (
    PracticeAttempt,
    PracticeCollection,
    PracticeQuestionEvent,
    PracticeRandomSet,
)
from app.models.student import Student
from app.models.user import User


class StudentPracticeRepository:
    def __init__(self, db: Session):
        self.db = db

    def grade(self, student_id: int) -> int | None:
        return self.db.scalar(select(Student.grade).where(Student.user_id == student_id, Student.withdrawn_at.is_(None)))

    def assigned_papers(self, student_ids, now):
        return self.db.execute(
            select(ExamParticipant.student_id, ExamPaper.id, Exam.title, ExamPaper.kind, ExamPaper.structure,
                   Exam.duration_minutes, Exam.practice_grade, Exam.practice_tags, ExamPaper.bank_labels,
                   ExamPaper.visibility)
            .select_from(ExamPaper).join(Exam, Exam.paper_id == ExamPaper.id)
            .join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
            .where(ExamParticipant.student_id.in_(student_ids), Exam.status == "published", Exam.kind == "practice",
                   Exam.opens_at <= now, ~_unfinished_exam(now))
            .order_by(Exam.opens_at.desc(), Exam.id.desc())
        )

    def teacher_papers(self, grade: int, now: datetime) -> list[tuple[int, str, str, Any, int | None, dict | None]]:
        last_closed_at = _last_published(Exam.closes_at)
        rows = self.db.execute(
            select(ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.structure,
                   _last_published(Exam.duration_minutes), ExamPaper.bank_labels)
            .where(*_open_for_practice(grade, now))
            .order_by(last_closed_at.desc(), ExamPaper.id.desc())
        )
        return [tuple(row) for row in rows]

    def bank_papers(self, student_id: int, grade: int, now: datetime):
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.created_by,
                   ExamPaper.structure, ExamPaper.source_file_id, ExamPaper.question_topics, ExamPaper.question_difficulties,
                   ExamPaper.question_classification)
            .where(or_(ExamPaper.created_by == student_id, and_(*_open_for_practice(grade, now, student_id))))
            .order_by(ExamPaper.id.desc())
        ).all()

    def knowledge_nodes(self):
        return self.db.scalar(select(DocumentFolderTree.nodes).where(DocumentFolderTree.id == 1)) or []

    def import_catalog(self):
        with self.db.begin():
            categories = ExamBankRepository(self.db).categories()
            # Materialize JSON before commit so reading it cannot autobegin the save transaction.
            return self.knowledge_nodes(), categories.names if categories else None

    def bank_attempts(self, student_id: int):
        return self.db.execute(
            select(PracticeAttempt.paper_id, PracticeAttempt.submitted_at, PracticeAttempt.results, PracticeAttempt.answers)
            .where(PracticeAttempt.student_id == student_id, PracticeAttempt.status.in_(("submitted", "auto_submitted")))
            .order_by(PracticeAttempt.submitted_at, PracticeAttempt.id)
        )

    def random_history(self, student_ids, since, now):
        return self.db.execute(select(
            PracticeRandomSet.id, PracticeRandomSet.student_id, PracticeRandomSet.title,
            PracticeRandomSet.started_at, PracticeRandomSet.submitted_at, PracticeRandomSet.checked,
            PracticeRandomSet.correct, PracticeRandomSet.question_count,
        ).where(PracticeRandomSet.student_id.in_(student_ids), PracticeRandomSet.submitted_at.between(since, now)))

    def lock_student(self, student_id):
        self.db.scalar(select(Student.user_id).where(Student.user_id == student_id).with_for_update())

    def pending_draw(self, student_id, *, lock=False):
        query = select(PracticeRandomSet).where(
            PracticeRandomSet.student_id == student_id, PracticeRandomSet.submitted_at.is_(None),
            PracticeRandomSet.draw.is_not(None),
        ).order_by(PracticeRandomSet.id.desc()).limit(1)
        if lock:
            self.lock_student(student_id)
            query = query.with_for_update()
        return self.db.scalar(query)

    def lock_random_set(self, student_id, key):
        return self.db.scalar(select(PracticeRandomSet).where(
            PracticeRandomSet.student_id == student_id, PracticeRandomSet.client_key == key,
        ).with_for_update())

    def completed_set(self, student_id, set_id):
        return self.db.scalar(select(PracticeRandomSet).where(
            PracticeRandomSet.student_id == student_id, PracticeRandomSet.id == set_id,
            PracticeRandomSet.submitted_at.is_not(None),
        ))

    def collection(self, student_id, key):
        return self.db.get(PracticeCollection, (student_id, str(key)), with_for_update=True)

    def collections(self, student_ids):
        return self.db.scalars(select(PracticeCollection).where(
            PracticeCollection.student_id.in_(student_ids), PracticeCollection.removed.is_(False),
        ).order_by(PracticeCollection.created_at.desc(), PracticeCollection.id))

    def collection_statuses(self, student_ids):
        return self.db.execute(select(
            PracticeRandomSet.student_id, PracticeRandomSet.collection_id, PracticeRandomSet.submitted_at,
        ).where(
            PracticeRandomSet.student_id.in_(student_ids), PracticeRandomSet.collection_id.is_not(None),
            or_(PracticeRandomSet.submitted_at.is_not(None), PracticeRandomSet.draw.is_not(None)),
        ).order_by(PracticeRandomSet.id.desc()))

    def review_papers(self, paper_ids, grade, now, student_id):
        return self.db.execute(select(
            ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.structure, ExamPaper.created_by,
        ).where(
            ExamPaper.id.in_(paper_ids),
            or_(ExamPaper.created_by == student_id, and_(*_open_for_practice(grade, now, student_id))),
        ))

    def review_events(self, student_id, keys):
        return self.db.scalars(select(PracticeQuestionEvent).where(
            PracticeQuestionEvent.student_id == student_id, PracticeQuestionEvent.client_key.in_(keys),
            PracticeQuestionEvent.action == "answer",
        ))

    def question_events(self, student_id: int):
        return self.db.scalars(
            select(PracticeQuestionEvent).where(PracticeQuestionEvent.student_id == student_id)
            .order_by(PracticeQuestionEvent.id)
        )

    def question_event(self, student_id: int, client_key: str):
        return self.db.scalar(select(PracticeQuestionEvent).where(
            PracticeQuestionEvent.student_id == student_id, PracticeQuestionEvent.client_key == client_key,
        ))

    def chapter_labels(self, student_ids: set[int]):
        return self.db.execute(
            select(PracticeQuestionEvent.student_id, PracticeQuestionEvent.paper_id,
                   PracticeQuestionEvent.question_id, PracticeQuestionEvent.data, ExamPaper.question_classification)
            .join(ExamPaper, ExamPaper.id == PracticeQuestionEvent.paper_id)
            .where(PracticeQuestionEvent.student_id.in_(student_ids), PracticeQuestionEvent.action == "tag")
            .order_by(PracticeQuestionEvent.id)
        )

    def personal_papers(self, student_ids: set[int]):
        return self.db.execute(
            select(ExamPaper.created_by, ExamPaper.id, ExamPaper.title, ExamPaper.kind, ExamPaper.structure, ExamPaper.bank_labels)
            .where(ExamPaper.created_by.in_(student_ids), ExamPaper.visibility == "bank")
            .order_by(ExamPaper.id.desc())
        ).all()

    def lock_own_paper(self, student_id: int, paper_id: int):
        """Chỉ đề em tự lưu và còn trong kho của em."""
        return self.db.scalar(select(ExamPaper).where(
            ExamPaper.created_by == student_id, ExamPaper.id == paper_id, ExamPaper.visibility == "bank",
        ).with_for_update())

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

    def paper_statuses(self, student_ids: set[int]):
        return self.db.execute(
            select(PracticeAttempt.student_id, PracticeAttempt.paper_id, PracticeAttempt.status).where(
                PracticeAttempt.student_id.in_(student_ids), PracticeAttempt.status != "cancelled",
            ).distinct()
        ).all()

    def lock_expired_attempts(self, cutoff: datetime, limit: int) -> list[PracticeAttempt]:
        return list(self.db.scalars(
            select(PracticeAttempt)
            .where(PracticeAttempt.status == "in_progress", PracticeAttempt.deadline_at < cutoff)
            .order_by(PracticeAttempt.deadline_at, PracticeAttempt.id)
            .limit(limit)
            .with_for_update(skip_locked=True)
        ))

    def students_with_expired_attempts(self, student_ids: set[int], cutoff: datetime):
        expired = select(PracticeAttempt.id).where(
            PracticeAttempt.student_id == Student.user_id, PracticeAttempt.status == "in_progress",
            PracticeAttempt.deadline_at < cutoff,
        ).exists()
        return self.db.execute(select(Student.user_id, Student.grade, expired).where(
            Student.user_id.in_(student_ids), Student.withdrawn_at.is_(None),
        ))

    def history(self, student_ids: set[int], grade: int, since: datetime, now: datetime):
        return self.db.execute(
            select(PracticeAttempt, ExamPaper.visibility, ExamPaper.created_by).join(ExamPaper, ExamPaper.id == PracticeAttempt.paper_id)
            .where(
                PracticeAttempt.student_id.in_(student_ids),
                PracticeAttempt.status.in_(("submitted", "auto_submitted")),
                PracticeAttempt.submitted_at.between(since, now),
                or_(ExamPaper.created_by == PracticeAttempt.student_id, and_(*_open_for_practice(grade, now, PracticeAttempt.student_id))),
            )
            .order_by(PracticeAttempt.submitted_at.desc(), PracticeAttempt.id.desc())
        )

    def is_open(self, student_id: int, paper_id: int, grade: int, now: datetime) -> bool:
        return self.db.scalar(select(ExamPaper.id).where(ExamPaper.id == paper_id, _available(student_id, grade, now))) is not None

    def practice_paper(self, student_id: int, paper_id: int, grade: int, now: datetime) -> Row | None:
        """Đề để dựng phiếu (không có đáp án), kèm thời lượng của kỳ thi gốc. None nếu đề không mở cho em luyện."""
        return self.db.execute(
            select(ExamPaper.id, ExamPaper.created_by,
                   func.coalesce(_assignment(Exam.title, student_id, now), ExamPaper.title).label("title"),
                   ExamPaper.kind, ExamPaper.structure, ExamPaper.source_file_id,
                   ExamSourceFile.kind.label("source_kind"),
                   func.coalesce(_assignment(Exam.duration_minutes, student_id, now),
                                 _last_published(Exam.duration_minutes)).label("duration"))
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(ExamPaper.id == paper_id, _available(student_id, grade, now))
        ).first()

    def paper_structure(self, paper_id: int) -> Row | None:
        return self.db.execute(
            select(ExamPaper.created_by, ExamPaper.kind, ExamPaper.title, ExamPaper.structure, ExamPaper.source_file_id,
                   ExamPaper.question_classification,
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

    def finished_attempts(self, student_id: int, paper_id: int):
        return self.db.scalars(
            select(PracticeAttempt).where(
                PracticeAttempt.student_id == student_id, PracticeAttempt.paper_id == paper_id,
                PracticeAttempt.status.in_(("submitted", "auto_submitted")),
            ).order_by(PracticeAttempt.id).with_for_update()
        ).all()

    def latest_single(self, student_id: int, paper_id: int, qid: str):
        return self.db.scalar(
            select(PracticeQuestionEvent).where(
                PracticeQuestionEvent.student_id == student_id, PracticeQuestionEvent.paper_id == paper_id,
                PracticeQuestionEvent.question_id == qid, PracticeQuestionEvent.action == "answer",
            ).order_by(PracticeQuestionEvent.id.desc()).limit(1).with_for_update()
        )

    def _grading_papers(self):
        return (
            select(ExamPaper.id, ExamPaper.created_by, ExamPaper.kind, ExamPaper.structure, ExamPaper.source_file_id,
                   ExamSourceFile.kind.label("source_kind"), ExamAnswerKey.key, ExamAnswerKey.version)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .outerjoin(ExamAnswerKey, ExamAnswerKey.paper_id == ExamPaper.id)
        )

    def grading_paper(self, paper_id: int):
        return self.db.execute(self._grading_papers().where(ExamPaper.id == paper_id)).first()

    def grading_papers(self, paper_ids: set[int]) -> dict[int, Row]:
        return {row.id: row for row in self.db.execute(self._grading_papers().where(ExamPaper.id.in_(paper_ids)))}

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
        .where(Exam.paper_id == ExamPaper.id, Exam.status == "published", Exam.kind != "practice")
        .order_by(Exam.closes_at.desc(), Exam.id.desc())
        .limit(1)
        .scalar_subquery()
    )


def _available(student_id: int, grade: int, now: datetime):
    return or_(
        and_(ExamPaper.created_by == student_id, ExamPaper.visibility == "bank"),
        and_(*_open_for_practice(grade, now, student_id)),
    )


def _assignment(column, student_id, now):
    return (select(column).join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
            .where(Exam.paper_id == ExamPaper.id, Exam.kind == "practice", Exam.status == "published",
                   Exam.opens_at <= now, ExamParticipant.student_id == student_id)
            .correlate(ExamPaper, PracticeAttempt)
            .order_by(Exam.opens_at.desc(), Exam.id.desc()).limit(1).scalar_subquery())


def _open_for_practice(grade: int, now: datetime, student_id=None) -> tuple:
    """Điều kiện đề của cô mở cho khối `grade` luyện: đề trong Kho, được mở riêng hoặc đã khóa và từng thi ở khối này. Mọi kỳ thi dùng
    đề đã xong.

    "Xong" là đã đóng, đã công bố điểm và không còn lượt đang làm. Cô đang soạn kỳ thi mới với đề này cũng tính là
    chưa xong, để học sinh không luyện trước đề sắp thi. Kỳ thi đã hủy bỏ qua.
    """
    by_teacher = select(User.id).where(User.id == ExamPaper.created_by, User.role.in_(TEACHING_STAFF)).exists()
    used_by_grade = (
        select(Exam.id)
        .join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
        .join(Class, Class.id == ExamParticipant.class_id)
        .where(Exam.paper_id == ExamPaper.id, Exam.status == "published", Exam.kind != "practice", Class.grade == grade)
        .exists()
    )
    from_bank = and_(
        ExamPaper.visibility == "bank",
        or_(ExamPaper.practice_grade == grade,
            and_(ExamPaper.practice_grade.is_(None), ExamPaper.status == "locked", used_by_grade)),
    )
    if student_id is not None:
        from_bank = or_(from_bank, _assignment(Exam.id, student_id, now).is_not(None))
    return by_teacher, from_bank, ~_unfinished_exam(now)


def _unfinished_exam(now):
    in_progress = (
        select(ExamAttempt.id).where(ExamAttempt.exam_id == Exam.id, ExamAttempt.status == "in_progress").exists()
    )
    return (
        select(Exam.id).correlate(ExamPaper)
        .where(
            Exam.paper_id == ExamPaper.id, Exam.kind != "practice",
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
