"""Truy vấn của giáo viên khi theo dõi và điều khiển phòng thi.

- Màn theo dõi: MỘT câu lấy mọi em, không cộng dồn từ nhật ký sự kiện.
- Thao tác lên lượt thi (gia hạn, mở lại, mở lượt mới) nằm ở đây; vòng đời lượt thi dùng chung
  (khóa dòng, chốt bài, ghi sự kiện) vẫn ở attempts/repository.py.
- Trợ giảng chỉ điều khiển phòng tự tạo khi còn phụ trách toàn bộ thí sinh.
  Khi thay đổi phân công, chỉ cho xem những em còn trong phạm vi.

Quy ước: repository không commit. Service quyết định ranh giới giao dịch.
"""

from __future__ import annotations

import time
from datetime import datetime

from sqlalchemy import and_, case, delete, exists, func, or_, select, text, update
from sqlalchemy.engine import Row
from sqlalchemy.orm import InstrumentedAttribute, Session, aliased

from app.core import clock
from app.core.enums.user_role import UserRole
from app.models.classroom import Class, ClassEnrollment
from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import ExamAttempt, ExamAttemptEvent, ExamLateSubmission
from app.models.exam_grading import ExamGradingKey
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamSourceFile
from app.models.student import Student
from app.models.user import User
from app.modules.classes.repository import assigned_students
from app.modules.exams.domain.shuffle import DOCX_SHUFFLE_VERSION


class MonitorRepository:
    def __init__(self, db: Session, assistant=None) -> None:
        self.db = db
        self.assistant = assistant

    def _visible_participants(self, *, lock=False):
        # Exams addressed to individual accounts have no participant class_id.
        scope = assigned_students(self.assistant, clock.center_local_now())
        classes = select(Class.id).where(Class.assistant_id == self.assistant)
        if lock:
            scope = scope.with_for_update(read=True)
            classes = classes.with_for_update(read=True)
        return and_(ExamParticipant.student_id.in_(scope), or_(
            ExamParticipant.class_id.is_(None),
            ExamParticipant.class_id.in_(classes),
        ))

    def _owns(self, teacher_id, *, lock=False):
        own = Exam.created_by == teacher_id
        if self.assistant is None:
            return own
        outside = select(ExamParticipant.student_id).where(
            ExamParticipant.exam_id == Exam.id, ~self._visible_participants(lock=lock),
        ).correlate(Exam)
        if lock:
            outside = outside.with_for_update(read=True)
        return and_(own, ~outside.exists())

    def _visible_exams(self, teacher_id):
        if self.assistant is None:
            return Exam.created_by == teacher_id
        shared = select(ExamParticipant.exam_id).where(self._visible_participants())
        teacher_room = and_(
            Exam.status == "published", Exam.kind != "practice",
            Exam.created_by.in_(select(User.id).where(User.role == UserRole.TEACHER)),
        )
        return and_(Exam.id.in_(shared), or_(Exam.created_by == teacher_id, teacher_room))

    def monitored_exam(self, exam_id, teacher_id):
        return self.db.scalar(select(Exam).where(Exam.id == exam_id, self._visible_exams(teacher_id)))

    def monitored_classes(self, exam, teacher_id):
        ids = (exam.audience or {}).get("class_ids", [])
        if self.assistant is None:
            return ids
        return [cid for cid in ids if cid in self.assigned_ids]

    @property
    def assigned_ids(self):
        if not hasattr(self, "_assigned_ids"):
            self._assigned_ids = set(self.db.scalars(select(Class.id).where(Class.assistant_id == self.assistant)))
        return self._assigned_ids

    # ----- quyền sở hữu -----
    def get_owned_exam(self, exam_id: int, teacher_id: int, *, for_update: bool = False) -> Exam | None:
        statement = (
            select(Exam)
            .where(Exam.id == exam_id, self._owns(teacher_id, lock=for_update))
            .execution_options(populate_existing=True)
        )
        return self.db.scalar(statement.with_for_update() if for_update else statement)

    def lock_published_for_read(self, exam_id: int, teacher_id: int) -> Exam | None:
        # Different attempts may change concurrently. Cancellation must wait for their commits.
        return self.db.scalar(select(Exam).where(
            Exam.id == exam_id, self._owns(teacher_id, lock=True), Exam.status == "published",
        ).with_for_update(read=True).execution_options(populate_existing=True))

    def has_attempt(self, exam_id: int) -> bool:
        return self.db.scalar(select(ExamAttempt.id).where(ExamAttempt.exam_id == exam_id).limit(1)) is not None

    def owns_attempt(self, attempt_id: int, teacher_id: int, exam_id: int | None = None) -> bool:
        """Lượt thi thuộc một kỳ thi do giáo viên này tạo (và đúng kỳ thi trên đường dẫn, nếu có)."""
        statement = (
            select(ExamAttempt.id)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .where(ExamAttempt.id == attempt_id, self._owns(teacher_id))
        )
        if exam_id is not None:
            statement = statement.where(ExamAttempt.exam_id == exam_id)
        return self.db.scalar(statement) is not None

    def attempt_events(self, attempt_id, types, before):
        event = ExamAttemptEvent
        query = select(event.id, event.type, event.server_at).where(
            event.attempt_id == attempt_id, event.type.in_(types)
        )
        if before is not None:
            query = query.where(event.id < before)
        return self.db.execute(query.order_by(event.id.desc()).limit(51)).all()

    def list_exams(self, teacher_id: int) -> list[Row]:
        """Kỳ thi đã phát hành hoặc đã hủy của giáo viên, kèm số người thi và số bài đã nộp."""
        visible = self._visible_exams(teacher_id)
        participant_filters, attempt_filters = [], []
        if self.assistant is not None:
            permitted = self._visible_participants()
            participant_filters.append(permitted)
            attempt_filters.append(exists().where(
                ExamParticipant.exam_id == ExamAttempt.exam_id,
                ExamParticipant.student_id == ExamAttempt.student_id, permitted,
            ))
        owned_exam_ids = select(Exam.id).where(
            visible, Exam.status.in_(("published", "cancelled")),
        )
        participants = (
            select(ExamParticipant.exam_id, func.count().label("participants"))
            .where(ExamParticipant.exam_id.in_(owned_exam_ids), *participant_filters)
            .group_by(ExamParticipant.exam_id)
            .subquery()
        )
        attempts = (
            select(
                ExamAttempt.exam_id,
                func.count(func.distinct(ExamAttempt.student_id)).label("started"),
                func.sum(case((ExamAttempt.status != "in_progress", 1), else_=0)).label("finished"),
                func.count(func.distinct(case(
                    (ExamAttempt.status.in_(("submitted", "auto_submitted")), ExamAttempt.student_id),
                ))).label("submitted_students"),
            )
            .where(ExamAttempt.exam_id.in_(owned_exam_ids), *attempt_filters)
            .group_by(ExamAttempt.exam_id)
            .subquery()
        )
        return list(self.db.execute(
            select(
                Exam.id, Exam.title, Exam.kind, Exam.homework_week, Exam.homework_mode, Exam.status, Exam.opens_at, Exam.closes_at, Exam.duration_minutes,
                Exam.results_visible_at, Exam.audience, Exam.created_by,
                func.coalesce(participants.c.participants, 0).label("participants"),
                func.coalesce(attempts.c.started, 0).label("started"),
                func.coalesce(attempts.c.finished, 0).label("finished"),
                func.coalesce(attempts.c.submitted_students, 0).label("submitted_students"),
            )
            .outerjoin(participants, participants.c.exam_id == Exam.id)
            .outerjoin(attempts, attempts.c.exam_id == Exam.id)
            .where(visible, Exam.status.in_(("published", "cancelled")))
            .order_by(Exam.opens_at.desc(), Exam.id.desc())
        ).all())

    def list_class_names(self, ids: set[int]) -> dict[int, str]:
        if not ids:
            return {}
        rows = self.db.execute(select(Class.id, Class.name).where(Class.id.in_(ids)))
        return {class_id: name for class_id, name in rows}

    def _result_class(self, student_id: InstrumentedAttribute[int], *, by_id: bool):
        enrolled_class = aliased(Class)
        # Đề giao theo tài khoản có thể thiếu lớp đã chốt. Chỉ suy ra từ ghi danh nếu có đúng một lớp.
        single_class_at_open = (
            select(func.min(enrolled_class.id if by_id else enrolled_class.name))
            .select_from(ClassEnrollment)
            .join(enrolled_class, enrolled_class.id == ClassEnrollment.class_id)
            .where(
                ClassEnrollment.student_id == student_id, ClassEnrollment.starts_at <= Exam.opens_at,
                or_(ClassEnrollment.ends_at.is_(None), ClassEnrollment.ends_at > Exam.opens_at),
                enrolled_class.starts_at <= Exam.opens_at,
                or_(enrolled_class.ends_at.is_(None), enrolled_class.ends_at > Exam.opens_at),
            )
            .having(func.count(func.distinct(enrolled_class.id)) == 1)
            .correlate(ExamAttempt, ExamParticipant, Exam)
            .scalar_subquery()
        )
        if by_id:
            return func.coalesce(Class.id, single_class_at_open).label("class_id")
        return func.coalesce(Class.name, single_class_at_open).label("class_name")

    def list_submitted_results(self, exam_id: int) -> list[Row]:
        newer = aliased(ExamAttempt)
        has_newer = exists().where(
            newer.exam_id == ExamAttempt.exam_id,
            newer.student_id == ExamAttempt.student_id,
            newer.attempt_no > ExamAttempt.attempt_no,
        )
        return list(self.db.execute(
            select(
                ExamAttempt.id.label("attempt_id"), ExamAttempt.attempt_no, ExamAttempt.student_id, User.full_name,
                self._result_class(ExamAttempt.student_id, by_id=False),
                self._result_class(ExamAttempt.student_id, by_id=True), Student.date_of_birth, Student.school_name,
                ExamAttempt.submitted_at, ExamAttempt.score, ExamAttempt.max_score,
                (~has_newer).label("is_current"),
            )
            .select_from(ExamAttempt)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(User, User.id == ExamAttempt.student_id)
            .outerjoin(Student, Student.user_id == ExamAttempt.student_id)
            .outerjoin(ExamParticipant, and_(
                ExamParticipant.exam_id == ExamAttempt.exam_id, ExamParticipant.student_id == ExamAttempt.student_id,
            ))
            .outerjoin(Class, Class.id == ExamParticipant.class_id)
            .where(ExamAttempt.exam_id == exam_id, ExamAttempt.status.in_(("submitted", "auto_submitted")))
            .order_by(ExamAttempt.submitted_at, ExamAttempt.id)
        ).all())

    def list_result_export_rows(self, exam_id: int) -> list[Row]:
        latest = aliased(ExamAttempt)
        latest_attempt_no = (
            select(func.max(latest.attempt_no))
            .where(latest.exam_id == ExamParticipant.exam_id, latest.student_id == ExamParticipant.student_id)
            .correlate(ExamParticipant)
            .scalar_subquery()
        )
        return list(self.db.execute(
            select(
                ExamParticipant.student_id, User.full_name, self._result_class(ExamParticipant.student_id, by_id=False),
                self._result_class(ExamParticipant.student_id, by_id=True), Student.date_of_birth, Student.school_name,
                case((ExamAttempt.status.in_(("submitted", "auto_submitted")), ExamAttempt.score)).label("score"),
                case((ExamAttempt.status.in_(("submitted", "auto_submitted")), ExamAttempt.max_score)).label("max_score"),
            )
            .select_from(ExamParticipant)
            .join(Exam, Exam.id == ExamParticipant.exam_id)
            .join(User, User.id == ExamParticipant.student_id)
            .outerjoin(Student, Student.user_id == ExamParticipant.student_id)
            .outerjoin(Class, Class.id == ExamParticipant.class_id)
            .outerjoin(ExamAttempt, and_(
                ExamAttempt.exam_id == ExamParticipant.exam_id,
                ExamAttempt.student_id == ExamParticipant.student_id,
                ExamAttempt.attempt_no == latest_attempt_no,
            ))
            .where(ExamParticipant.exam_id == exam_id)
            .order_by(User.full_name, ExamParticipant.student_id)
        ).all())

    def get_submitted_attempt(self, exam_id: int, attempt_id: int, teacher_id: int) -> Row | None:
        return self.db.execute(
            select(
                ExamAttempt, User.full_name, Exam.title, Exam.shuffle_questions, ExamPaper.kind, ExamPaper.structure,
                ExamPaper.source_file_id,
                ExamSourceFile.kind.label("source_kind"), ExamGradingKey.key.label("answer_key"),
            )
            .select_from(ExamAttempt)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .join(User, User.id == ExamAttempt.student_id)
            .join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .outerjoin(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .outerjoin(ExamGradingKey, ExamGradingKey.exam_id == Exam.id)
            .where(
                ExamAttempt.id == attempt_id, ExamAttempt.exam_id == exam_id, self._owns(teacher_id),
                ExamAttempt.status.in_(("submitted", "auto_submitted")),
            )
        ).first()

    # ----- bài nộp muộn -----
    def list_late_submissions(self, exam_id: int) -> list[Row]:
        return list(self.db.execute(
            select(
                ExamLateSubmission.id, ExamLateSubmission.attempt_id, ExamLateSubmission.received_at,
                ExamLateSubmission.reason, ExamLateSubmission.decision, ExamAttempt.student_id,
                ExamAttempt.attempt_no, ExamAttempt.status, ExamAttempt.answers.label("official"),
                ExamLateSubmission.answers.label("late"),
                ExamAttempt.receipt_code,
            )
            .join(ExamAttempt, ExamAttempt.id == ExamLateSubmission.attempt_id)
            .where(ExamAttempt.exam_id == exam_id)
            .order_by(ExamLateSubmission.received_at, ExamLateSubmission.id)
        ).all())

    def get_late_attempt_id(self, late_id: int, exam_id: int) -> int | None:
        return self.db.scalar(
            select(ExamLateSubmission.attempt_id)
            .join(ExamAttempt, ExamAttempt.id == ExamLateSubmission.attempt_id)
            .where(ExamLateSubmission.id == late_id, ExamAttempt.exam_id == exam_id)
        )

    def lock_late_submission(self, late_id: int, exam_id: int) -> ExamLateSubmission | None:
        return self.db.scalars(
            select(ExamLateSubmission)
            .join(ExamAttempt, ExamAttempt.id == ExamLateSubmission.attempt_id)
            .where(ExamLateSubmission.id == late_id, ExamAttempt.exam_id == exam_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        ).first()

    # ----- vòng đời kỳ thi đã phát hành -----
    def cancel_exam(self, exam_id: int, teacher_id: int) -> int:
        result = self.db.execute(
            update(Exam)
            .where(Exam.id == exam_id, Exam.created_by == teacher_id, Exam.status == "published")
            .values(status="cancelled", results_scheduled_at=None, version=Exam.version + 1)
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def has_in_progress_attempt(self, exam_id: int) -> bool:
        return self.db.scalar(select(ExamAttempt.id).where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.status == "in_progress",
        ).limit(1)) is not None

    def lock_due_results(self, now: datetime) -> list[Exam]:
        active = exists().where(ExamAttempt.exam_id == Exam.id, ExamAttempt.status == "in_progress")
        stmt = (
            select(Exam)
            .where(Exam.status == "published", Exam.results_scheduled_at <= now, Exam.closes_at <= now, ~active)
            .order_by(Exam.results_scheduled_at, Exam.id)
            .limit(32)
            .with_for_update(skip_locked=True)
            .execution_options(populate_existing=True)
        )
        return list(self.db.scalars(stmt))

    # ----- theo dõi -----
    def list_participants_with_latest_attempt(self, exam_id: int, *, scoped=False) -> list[Row]:
        """Mọi người có tên trong kỳ thi kèm lượt hiện hành (attempt_no lớn nhất), kể cả em chưa vào.

        Không kéo cột đáp án (JSON) về: 500 em x vài KB mỗi lần cô làm mới là vô ích. Số câu đã trả lời lấy bằng
        JSON_LENGTH ngay trong MySQL.
        """
        latest = (
            select(
                ExamAttempt.exam_id.label("exam_id"),
                ExamAttempt.student_id.label("student_id"),
                func.max(ExamAttempt.attempt_no).label("attempt_no"),
            )
            .where(ExamAttempt.exam_id == exam_id)
            .group_by(ExamAttempt.exam_id, ExamAttempt.student_id)
            .subquery()
        )
        stmt = (
            select(
                ExamParticipant.student_id,
                User.full_name,
                ExamParticipant.class_id, Class.name.label("class_name"), ExamParticipant.homework_due_at,
                ExamAttempt.id.label("attempt_id"),
                ExamAttempt.attempt_no,
                ExamAttempt.status,
                ExamAttempt.started_at,
                ExamAttempt.deadline_at,
                ExamAttempt.last_seen_at,
                ExamAttempt.submitted_at,
                ExamAttempt.current_item,
                ExamAttempt.score,
                ExamAttempt.max_score,
                ExamAttempt.away_count,
                ExamAttempt.away_ms,
                ExamAttempt.fullscreen_exit_count,
                ExamAttempt.offline_count,
                ExamAttempt.grant_reason,
                ExamAttempt.receipt_code,
                ExamAttempt.content_digest,
                # Lấy nguyên đáp án (khoảng 1 KB mỗi em) để đếm bằng answered_count: JSON_LENGTH đếm cả ô đã xóa trắng.
                ExamAttempt.answers,
            )
            .select_from(ExamParticipant)
            .join(User, User.id == ExamParticipant.student_id)
            .outerjoin(Class, Class.id == ExamParticipant.class_id)
            .outerjoin(
                latest,
                and_(latest.c.exam_id == ExamParticipant.exam_id, latest.c.student_id == ExamParticipant.student_id),
            )
            .outerjoin(
                ExamAttempt,
                and_(
                    ExamAttempt.exam_id == latest.c.exam_id,
                    ExamAttempt.student_id == latest.c.student_id,
                    ExamAttempt.attempt_no == latest.c.attempt_no,
                ),
            )
            .where(ExamParticipant.exam_id == exam_id)
            .order_by(User.full_name, ExamParticipant.student_id)
        )
        if scoped:
            stmt = stmt.where(self._visible_participants())
        return list(self.db.execute(stmt).all())

    def is_participant(self, exam_id: int, student_id: int) -> bool:
        return self.db.scalar(
            select(ExamParticipant.student_id).where(
                ExamParticipant.exam_id == exam_id, ExamParticipant.student_id == student_id
            )
        ) is not None

    def _active_student_accounts(self, *, lock=False):
        statement = (
            select(User.id.label("student_id"), User.full_name, User.phone_number, Student.grade)
            .join(Student, Student.user_id == User.id)
            .where(User.role == UserRole.STUDENT, User.is_active.is_(True))
        )

        if self.assistant is not None:
            scope = assigned_students(self.assistant, clock.center_local_now())
            if lock:
                scope = scope.with_for_update(read=True)
            statement = statement.where(User.id.in_(scope), Student.withdrawn_at.is_(None))
        return statement

    def find_addable_students(self, exam_id: int, query: str) -> list[Row]:
        already_in_exam = exists().where(ExamParticipant.exam_id == exam_id, ExamParticipant.student_id == User.id)
        statement = self._active_student_accounts().where(
            ~already_in_exam,
            or_(User.full_name.icontains(query, autoescape=True), User.phone_number.contains(query, autoescape=True)),
        )
        return list(self.db.execute(statement.order_by(User.full_name, User.id).limit(20)))

    def lock_active_student(self, student_id: int) -> Row | None:
        return self.db.execute(
            self._active_student_accounts(lock=True).where(User.id == student_id).with_for_update(read=True)
        ).first()

    def add_student(self, exam_id: int, student_id: int) -> None:
        self.db.add(ExamParticipant(exam_id=exam_id, student_id=student_id, added_via="student"))

    def student_has_attempt(self, exam_id: int, student_id: int) -> bool:
        return self.db.scalar(select(ExamAttempt.id).where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.student_id == student_id).limit(1)) is not None

    def remove_participant(self, exam_id: int, student_id: int) -> None:
        self.db.execute(delete(ExamParticipant).where(
            ExamParticipant.exam_id == exam_id, ExamParticipant.student_id == student_id))

    # ----- gia hạn -----
    def extend_attempt_deadline(self, attempt_id: int, new_deadline: datetime) -> int:
        """Chỉ gia hạn lượt đang làm và chỉ kéo dài ra (không rút ngắn)."""
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.id == attempt_id, ExamAttempt.status == "in_progress", ExamAttempt.deadline_at < new_deadline)
            .values(deadline_at=new_deadline)
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def lock_extendable_attempt_ids(self, exam_id: int, now: datetime, *, wait_seconds: float = 1.5,
                                    pause: float = 0.015) -> list[int] | None:
        """Lock every attempt that can still be extended. Return None if some stay busy past wait_seconds.

        The caller holds the exam lock, while force-submit and reopen may hold an attempt and wait for the
        exam. Never block on an attempt here: lock free rows with SKIP LOCKED and pick up rows held by an
        autosave or a submit batch once released. Only rows read under the lock decide eligibility.
        """
        pending = set(self.db.scalars(select(ExamAttempt.id).where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.status == "in_progress", ExamAttempt.deadline_at > now,
        )))
        locked: list[int] = []
        give_up = time.monotonic() + wait_seconds
        while pending:
            for row in self.db.execute(
                select(ExamAttempt.id, ExamAttempt.status, ExamAttempt.deadline_at)
                .where(ExamAttempt.id.in_(pending)).order_by(ExamAttempt.id)
                .with_for_update(skip_locked=True)
            ):
                pending.discard(row.id)
                if row.status == "in_progress" and row.deadline_at > now:
                    locked.append(row.id)
            if pending:
                if time.monotonic() >= give_up:
                    return None
                time.sleep(pause)
        return sorted(locked)

    def extend_attempts(self, exam_id: int, ids: list[int], minutes: int) -> None:
        # Update exactly the locked attempts that receive an extension event.
        if ids:
            self.db.execute(
                update(ExamAttempt)
                .where(ExamAttempt.exam_id == exam_id, ExamAttempt.id.in_(ids))
                .values(deadline_at=func.date_add(ExamAttempt.deadline_at, text(f"INTERVAL {int(minutes)} MINUTE")))
                .execution_options(synchronize_session=False)
            )

    def extend_exam_close(self, exam_id: int, teacher_id: int, minutes: int) -> int:
        """Dời giờ đóng phòng để em vào muộn sau này cũng được tính theo giờ mới. Chỉ kỳ thi của chính giáo viên."""
        result = self.db.execute(
            update(Exam)
            .where(Exam.id == exam_id, Exam.created_by == teacher_id, Exam.status == "published")
            .values(
                closes_at=func.date_add(Exam.closes_at, text(f"INTERVAL {int(minutes)} MINUTE")),
                version=Exam.version + 1,
            )
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    # ----- mở lại, mở lượt mới -----
    def reopen_attempt(self, attempt_id: int, new_deadline: datetime) -> int:
        """Mở lại lượt đã bị hệ thống tự chốt để em làm tiếp, giữ nguyên đáp án đã lưu.

        Tăng write_epoch để mọi thiết bị đã mất quyền phải đồng bộ lại. Xóa biên nhận cũ vì bài chưa còn là bản nộp.
        """
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.id == attempt_id, ExamAttempt.status == "auto_submitted")
            .values(
                status="in_progress", deadline_at=new_deadline, write_epoch=ExamAttempt.write_epoch + 1,
                receipt_code=None, submitted_at=None, content_digest=None, submit_request_id=None,
                score=None, max_score=None,
            )
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def lock_student_attempts(self, exam_id: int, student_id: int) -> list[ExamAttempt]:
        """Khóa mọi lượt của em trong kỳ thi để hai lần bấm "mở lượt mới" không cùng tính ra một số lượt."""
        return list(
            self.db.scalars(
                select(ExamAttempt)
                .where(ExamAttempt.exam_id == exam_id, ExamAttempt.student_id == student_id)
                .order_by(ExamAttempt.attempt_no)
                .with_for_update()
                .execution_options(populate_existing=True)
            )
        )

    def insert_extra_attempt(
        self, *, exam_id: int, student_id: int, attempt_no: int, now: datetime, deadline_at: datetime,
        granted_by: int, reason: str | None, shuffle_seed: int,
    ) -> int:
        attempt = ExamAttempt(
            exam_id=exam_id, student_id=student_id, attempt_no=attempt_no, started_at=now, deadline_at=deadline_at,
            status="in_progress", answers={}, answers_version=0, write_epoch=1, shuffle_seed=shuffle_seed,
            shuffle_version=DOCX_SHUFFLE_VERSION,
            granted_by=granted_by, grant_reason=reason[:200] if reason is not None else None, last_seen_at=None,
        )
        self.db.add(attempt)
        self.db.flush()
        return attempt.id
