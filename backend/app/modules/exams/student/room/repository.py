"""Truy vấn phía học sinh: kỳ thi, đề làm bài và bài đã nộp của chính em."""

from collections.abc import Sequence

from sqlalchemy import Row, and_, func, select, tuple_
from sqlalchemy.orm import Session, aliased

from app.models.classroom import Class
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt, ExamAttemptEvent
from app.models.exam_grading import ExamGradingKey
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.user import User

from .lobby_pdf import MAX_BYTES


class StudentRoomRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def lock_exam_for_answer_review(self, exam_id: int) -> None:
        # Chia sẻ khóa kỳ thi với luồng bổ sung học sinh, trước khi đọc danh sách dự thi.
        self.db.scalar(
            select(Exam.id).where(Exam.id == exam_id, Exam.status == "published", Exam.show_correct_answers.is_(True))
            .with_for_update(read=True)
        )

    def listed_scores(self, student_ids: set[int]) -> Sequence[Row]:
        return self.db.execute(
            select(ExamAttempt.student_id, ExamAttempt.id.label("attempt_id"), ExamAttempt.submitted_at,
                   ExamAttempt.score, ExamAttempt.max_score, Exam.title)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id,
                                        ExamParticipant.student_id == ExamAttempt.student_id))
            .where(
                ExamAttempt.student_id.in_(student_ids),
                Exam.status == "published",
                ExamAttempt.status.in_(("submitted", "auto_submitted")),
                ExamAttempt.submitted_at.is_not(None),
            )
            .order_by(ExamAttempt.submitted_at, ExamAttempt.id)
        ).all()

    def topic_rows(self, student_ids, now):
        later = aliased(ExamAttempt)
        newer_attempt = select(later.id).where(
            later.exam_id == ExamAttempt.exam_id, later.student_id == ExamAttempt.student_id,
            later.attempt_no > ExamAttempt.attempt_no,
        ).exists()
        active = aliased(ExamAttempt)
        exam_has_active = select(active.id).where(active.exam_id == Exam.id, active.status == "in_progress").exists()
        return self.db.execute(
            select(ExamAttempt.student_id, ExamAttempt.submitted_at, ExamAttempt.answers, ExamPaper.question_topics, ExamGradingKey.key)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id,
                                        ExamParticipant.student_id == ExamAttempt.student_id))
            .join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .join(ExamGradingKey, ExamGradingKey.exam_id == Exam.id)
            .where(ExamAttempt.student_id.in_(student_ids), Exam.kind == "exam", Exam.status == "published",
                   Exam.closes_at <= now, Exam.results_visible_at <= now, Exam.show_correct_answers.is_(True),
                   ExamAttempt.status.in_(("submitted", "auto_submitted")), ExamAttempt.submitted_at.is_not(None),
                   ExamAttempt.score.is_not(None), ExamPaper.question_topics.is_not(None),
                   ~newer_attempt, ~exam_has_active)
        ).all()

    def lobby(self, exam_id: int, student_ids: set[int] | None = None):
        query = (
            select(User.id, User.access_version, User.role, User.is_active, User.must_change_password,
                   Exam.status, Exam.opens_at, func.coalesce(ExamParticipant.homework_due_at, Exam.closes_at).label("closes_at"), Exam.duration_minutes, Exam.early_entry)
            .select_from(Exam).join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
            .join(User, User.id == ExamParticipant.student_id)
            .where(Exam.id == exam_id, Exam.kind != "practice", Exam.status.in_(("published", "cancelled")))
        )
        if student_ids is not None:
            query = query.where(User.id.in_(student_ids))
        return {row.id: row for row in self.db.execute(query)}

    def lobby_source(self, exam_id: int):
        return self.db.execute(
            select(ExamSourceFile.storage_path, ExamSourceFile.owner_id, ExamSourceFile.sha256,
                   ExamSourceFile.size_bytes)
            .select_from(Exam).join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .join(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(Exam.id == exam_id, Exam.status == "published", ExamSourceFile.kind == "pdf")
        ).first()

    def list_exams(self, student_ids: set[int]) -> Sequence[Row]:
        """Kỳ thi đã phát hành mà em có tên, kèm lượt hiện hành (attempt_no lớn nhất) nếu đã vào."""
        latest = (
            select(ExamAttempt.student_id, ExamAttempt.exam_id, func.max(ExamAttempt.attempt_no).label("attempt_no"))
            .where(ExamAttempt.student_id.in_(student_ids))
            .group_by(ExamAttempt.student_id, ExamAttempt.exam_id)
            .subquery()
        )
        return self.db.execute(
            select(
                Exam.id, Exam.title, Exam.kind, Exam.homework_week, Class.grade.label("homework_grade"), Exam.opens_at, func.coalesce(ExamParticipant.homework_due_at, Exam.closes_at).label("closes_at"), Exam.duration_minutes, Exam.results_visible_at,
                Exam.early_entry, ExamParticipant.student_id,
                ExamAttempt.id.label("attempt_id"), ExamAttempt.status.label("attempt_status"),
                ExamAttempt.deadline_at, ExamAttempt.receipt_code,
            )
            .select_from(Exam)
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id, ExamParticipant.student_id.in_(student_ids)))
            .outerjoin(Class, Class.id == ExamParticipant.class_id)
            .outerjoin(latest, and_(latest.c.exam_id == Exam.id, latest.c.student_id == ExamParticipant.student_id))
            .outerjoin(
                ExamAttempt,
                and_(
                    ExamAttempt.exam_id == Exam.id,
                    ExamAttempt.student_id == ExamParticipant.student_id,
                    ExamAttempt.attempt_no == latest.c.attempt_no,
                ),
            )
            .where(Exam.status == "published", Exam.kind != "practice")
            .order_by(Exam.opens_at.desc(), Exam.id.desc())
        ).all()

    def get_exam_paper(self, exam_id: int) -> Row | None:
        """Đề của kỳ thi: chỉ cấu trúc phiếu (không đáp án) và tệp nguồn."""
        return self.db.execute(
            select(Exam.id, Exam.title, Exam.closes_at, Exam.show_correct_answers, Exam.shuffle_questions, Exam.page_view,
                   ExamPaper.id.label("paper_id"), ExamPaper.kind, ExamPaper.structure,
                   ExamPaper.source_file_id, ExamPaper.created_by, ExamSourceFile.kind.label("source_kind"),
                   ExamSourceFile.size_bytes.label("source_size"))
            .join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(Exam.id == exam_id)
        ).first()

    def get_attempt_exam_id(self, attempt_id: int, student_id: int) -> int | None:
        return self.db.scalar(
            select(ExamAttempt.exam_id).where(ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id)
        )

    @staticmethod
    def _timings():
        forced = select(ExamAttemptEvent.id).where(
            ExamAttemptEvent.attempt_id == ExamAttempt.id,
            ExamAttemptEvent.type == "teacher_force_submit",
            ExamAttemptEvent.payload["receipt"].as_string() == ExamAttempt.receipt_code,
        ).exists()
        return (
            select(ExamAttempt.id, ExamAttempt.student_id, ExamAttempt.exam_id, ExamAttempt.deadline_at,
                   Exam.status.label("exam_status"), ExamAttempt.status, ExamAttempt.receipt_code,
                   ExamAttempt.write_epoch)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(User, User.id == ExamAttempt.student_id)
            .where(
                User.is_active.is_(True), Exam.status.in_(("published", "cancelled")),
                (ExamAttempt.status == "in_progress") | ((ExamAttempt.status == "auto_submitted") & forced),
            )
        )

    def attempt_timing(self, attempt_id: int, student_id: int):
        return self.db.execute(self._timings().where(
            ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id,
        )).one_or_none()

    def initial_timings(self, pairs):
        rows = self.db.execute(self._timings().where(ExamAttempt.id.in_({aid for aid, _ in pairs})))
        return {(row.id, row.student_id): row for row in rows if (row.id, row.student_id) in pairs}

    def room_timings(self, exam_id: int):
        rows = self.db.execute(self._timings().where(ExamAttempt.exam_id == exam_id))
        return {(row.id, row.student_id): row for row in rows}

    def get_source_file(self, source_file_id: int) -> Row | None:
        return self.db.execute(
            select(ExamSourceFile.owner_id, ExamSourceFile.storage_path, ExamSourceFile.kind, ExamSourceFile.sha256)
            .where(ExamSourceFile.id == source_file_id)
        ).first()

    def pdf_sources(self, pairs: set[tuple[int, int]], review_exam_id: int | None, *, release_exam_id: int | None = None):
        # A zero attempt means the latest attempt, including one still in progress.
        a = ExamAttempt
        query = (select(a.student_id, a.id.label("attempt_id"), a.attempt_no, a.status, a.deadline_at,
                        Exam.page_view, Exam.shuffle_questions, ExamSourceFile.id.label("source_id"),
                        ExamSourceFile.owner_id, ExamSourceFile.storage_path, ExamSourceFile.kind, ExamSourceFile.sha256)
                 .select_from(a)
                 .join(User, User.id == a.student_id)
                 .join(Exam, Exam.id == a.exam_id)
                 .join(ExamPaper, ExamPaper.id == Exam.paper_id)
                 .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
                 .where(User.is_active.is_(True), Exam.status == "published"))
        if release_exam_id is not None:
            query = (query.join(ExamParticipant, and_(ExamParticipant.exam_id == a.exam_id,
                                                      ExamParticipant.student_id == a.student_id))
                     .where(a.exam_id == release_exam_id, a.status == "in_progress", Exam.early_entry.is_(True),
                            ExamSourceFile.kind == "pdf", ExamSourceFile.size_bytes <= MAX_BYTES,
                            tuple_(a.student_id, a.id).in_(sorted(pairs))))
        elif review_exam_id is None:
            query = query.where(tuple_(a.student_id, a.id).in_(sorted(pairs)))
        else:
            query = (query.join(ExamParticipant, and_(ExamParticipant.exam_id == a.exam_id,
                                                      ExamParticipant.student_id == a.student_id))
                     .where(a.exam_id == review_exam_id, a.student_id.in_({uid for uid, _ in pairs}))
                     .order_by(a.attempt_no.desc()))
        return self.db.execute(query).all()

    def get_review_attempt(self, exam_id: int, student_id: int, attempt_id: int | None) -> ExamAttempt | None:
        query = (
            select(ExamAttempt)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(ExamParticipant, and_(ExamParticipant.exam_id == Exam.id, ExamParticipant.student_id == student_id))
            .where(Exam.id == exam_id, Exam.status == "published", ExamAttempt.student_id == student_id)
        )
        if attempt_id is not None:
            return self.db.scalar(query.where(ExamAttempt.id == attempt_id))
        return self.db.scalar(query.order_by(ExamAttempt.attempt_no.desc()).limit(1))

    def get_correct_answers(self, exam_id: int) -> dict:
        key = self.db.scalar(select(ExamGradingKey.key).where(ExamGradingKey.exam_id == exam_id)) or {}
        return {question_id: entry["correct"] for question_id, entry in key.items()}
