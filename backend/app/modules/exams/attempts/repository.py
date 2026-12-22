"""Truy cập dữ liệu lượt thi. Mỗi hàm là một câu lệnh SQL có chủ đích (docs/design/exam-room-concurrency.md mục 4).

Đây là lớp MySQL: dùng INSERT ... ON DUPLICATE KEY UPDATE, SELECT ... FOR UPDATE SKIP LOCKED và
`rowcount` kiểu CLIENT_FOUND_ROWS. Test của lớp này phải chạy trên MySQL thật (SQLite bỏ qua khóa dòng).

Quy ước: repository không commit. Service quyết định ranh giới giao dịch.
"""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import exists, func, insert, or_, select, text, update
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.engine import Row
from sqlalchemy.orm import Session

from app.models.exam import Exam, ExamParticipant
from app.models.exam_attempt import (
    ExamAttempt,
    ExamAttemptEvent,
    ExamGradeHistory,
    ExamLateSubmission,
)
from app.models.exam_paper import ExamAnswerKey
from app.models.user import User
from app.modules.exams.domain.shuffle import DOCX_SHUFFLE_VERSION


class AttemptRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    @staticmethod
    def _all_participants_submitted(exam_id: int):
        submitted = exists().where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.student_id == ExamParticipant.student_id,
            ExamAttempt.status.in_(("submitted", "auto_submitted")),
        ).correlate(ExamParticipant)
        return ~exists().where(ExamParticipant.exam_id == exam_id, ~submitted)

    def all_participants_submitted(self, exam_id: int) -> bool:
        return bool(self.db.scalar(select(self._all_participants_submitted(exam_id))))

    def answers_can_be_released(self, exam_id: int, *, room_closed: bool) -> bool:
        all_attempts_finished = ~exists().where(ExamAttempt.exam_id == exam_id, ExamAttempt.status == "in_progress")
        allowed = all_attempts_finished if room_closed else all_attempts_finished & self._all_participants_submitted(exam_id)
        return bool(self.db.scalar(select(allowed)))

    # ----- bắt đầu hoặc tiếp tục -----
    def get_exam_for_participant(self, exam_id: int, student_id: int) -> Row | None:
        """Quyền và cửa sổ thi trong một câu: kỳ thi tồn tại VÀ em có tên trong danh sách."""
        return self.db.execute(
            select(
                Exam.id, Exam.status, Exam.opens_at, func.coalesce(ExamParticipant.homework_due_at, Exam.closes_at).label("closes_at"),
                Exam.duration_minutes, Exam.paper_id,
            )
            .join(ExamParticipant, ExamParticipant.exam_id == Exam.id)
            .where(Exam.id == exam_id, Exam.kind != "practice", ExamParticipant.student_id == student_id)
        ).first()

    def lock_start_window(self, exam_id: int, student_id: int | None = None):
        # Shared across entrants, exclusive against a schedule change until the first attempt commits.
        if student_id is None:
            # The batched fast path has one common deadline. Homework falls back to individual entry.
            statement = select(Exam.status, Exam.opens_at, Exam.closes_at, Exam.duration_minutes).where(
                Exam.id == exam_id, Exam.kind == "exam")
        else:
            statement = select(
                Exam.status, Exam.opens_at, func.coalesce(ExamParticipant.homework_due_at, Exam.closes_at).label("closes_at"),
                Exam.duration_minutes,
            ).join(ExamParticipant, ExamParticipant.exam_id == Exam.id).where(
                Exam.id == exam_id, Exam.kind != "practice", ExamParticipant.student_id == student_id)
        return self.db.execute(statement.with_for_update(read=True)).first()

    def first_time_participants(self, exam_id: int, ids: list[int]):
        return set(self.db.scalars(
            select(ExamParticipant.student_id).where(
                ExamParticipant.exam_id == exam_id, ExamParticipant.student_id.in_(ids),
                ~exists().where(ExamAttempt.exam_id == exam_id,
                                ExamAttempt.student_id == ExamParticipant.student_id),
            )
        ))

    def insert_first_attempts(self, exam_id, now, deadline, devices, seeds):
        self.db.execute(insert(ExamAttempt), [
            dict(exam_id=exam_id, student_id=uid, attempt_no=1, started_at=now, deadline_at=deadline,
                 status="in_progress", answers={}, answers_version=0, write_epoch=1, device_id=devices[uid],
                 shuffle_seed=seed, shuffle_version=DOCX_SHUFFLE_VERSION, last_seen_at=now)
            for uid, seed in seeds.items()
        ])
        return self.db.scalars(select(ExamAttempt).where(
            ExamAttempt.exam_id == exam_id, ExamAttempt.student_id.in_(list(seeds)), ExamAttempt.attempt_no == 1,
        )).all()

    def create_first_attempt_if_absent(
        self, *, exam_id: int, student_id: int, now: datetime, deadline_at: datetime,
        device_id: str | None, shuffle_seed: int,
    ) -> None:
        """Bấm "Bắt đầu" lặp hay nhiều tab cùng lúc vẫn chỉ có một dòng nhờ UNIQUE(exam, student, attempt_no).

        ON DUPLICATE KEY UPDATE id = id là phép không đổi gì: giữ nguyên hạn nộp và hạt giống của lượt đã có.
        """
        stmt = mysql_insert(ExamAttempt).values(
            exam_id=exam_id, student_id=student_id, attempt_no=1, started_at=now,
            deadline_at=deadline_at, status="in_progress", answers={}, answers_version=0,
            write_epoch=1, device_id=device_id, shuffle_seed=shuffle_seed, shuffle_version=DOCX_SHUFFLE_VERSION,
            last_seen_at=now,
        )
        self.db.execute(stmt.on_duplicate_key_update(id=ExamAttempt.id))

    def get_current_attempt(
        self, exam_id: int, student_id: int, *, for_update: bool = False,
    ) -> ExamAttempt | None:
        """Lượt tính điểm của em: attempt_no lớn nhất. Luôn đọc lại từ DB, không dùng bản trong phiên."""
        statement = (
            select(ExamAttempt)
            .where(ExamAttempt.exam_id == exam_id, ExamAttempt.student_id == student_id)
            .order_by(ExamAttempt.attempt_no.desc())
            .limit(1)
            .execution_options(populate_existing=True)
        )
        if for_update:
            statement = statement.with_for_update()
        return self.db.scalars(statement).first()

    def get_attempt(self, attempt_id: int) -> ExamAttempt | None:
        return self.db.scalars(
            select(ExamAttempt).where(ExamAttempt.id == attempt_id).execution_options(populate_existing=True)
        ).first()

    def deadline(self, attempt_id, student_id):
        return self.db.scalar(select(ExamAttempt.deadline_at).where(
            ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id))

    def submission_contexts(self, exam_id, student_ids):
        return {row.id: row for row in self.db.execute(
            select(User.id, User.is_active.label("active"), Exam.status, Exam.paper_id)
            .select_from(User).join(Exam, Exam.id == exam_id).where(User.id.in_(student_ids)))}

    def submission_context(self, exam_id: int, student_id: int):
        # Read after locking the attempt. Keep the shared answer key lock separate.
        active = select(User.is_active).where(User.id == student_id).scalar_subquery()
        return self.db.execute(
            select(active.label("active"), Exam.status, Exam.paper_id).where(Exam.id == exam_id)
        ).one_or_none()

    def get_exam_status(self, exam_id: int) -> str | None:
        return self.db.scalar(select(Exam.status).where(Exam.id == exam_id))

    def was_swept(self, attempt_id: int) -> bool:
        # Regrading the answer key does not change who closed the attempt.
        return self.db.scalar(select(ExamGradeHistory.reason).where(
            ExamGradeHistory.attempt_id == attempt_id, ExamGradeHistory.reason != "answer_key_changed",
        ).order_by(ExamGradeHistory.id.desc()).limit(1)) == "auto_submit"

    def retire_pending_copies(self, attempt_id: int, reason: str) -> int:
        # Caller holds the attempt lock, just like a teacher deciding a late copy.
        return self.db.execute(update(ExamLateSubmission).where(
            ExamLateSubmission.attempt_id == attempt_id, ExamLateSubmission.decision == "pending",
        ).values(decision="rejected", reason=reason)).rowcount

    def late_submission_answers(self, attempt_id: int) -> list[dict[str, Any]]:
        return list(
            self.db.scalars(select(ExamLateSubmission.answers).where(
                ExamLateSubmission.attempt_id == attempt_id,
                or_(ExamLateSubmission.reason.is_(None), ExamLateSubmission.reason != "superseded_by_reopen"),
            ))
        )

    def is_student_active(self, student_id: int) -> bool:
        return bool(self.db.scalar(select(User.is_active).where(User.id == student_id)))

    # ----- lưu bài: một câu lệnh -----
    def save_answers(
        self, *, attempt_id: int, student_id: int, epoch: int, base_version: int,
        answers: dict[str, Any], now: datetime, grace_floor: datetime,
        current_item: str | None, item_ms: dict[str, int] | None,
        away_count: int, away_ms: int, fullscreen_exit_count: int, offline_count: int,
    ) -> int:
        """Ghi toàn bộ đáp án nếu và chỉ nếu mọi điều kiện còn đúng. Trả số dòng khớp (1 hoặc 0).

        Mọi điều kiện (đúng chủ bài, còn đang làm, đúng quyền ghi, đúng phiên bản, còn hạn, tài khoản còn hoạt
        động) nằm TRONG câu lệnh, nên không có khe hở giữa kiểm tra và ghi. Bộ đếm dùng GREATEST để gửi lại
        cùng giá trị hay gửi lệch thứ tự đều không làm số lùi.
        """
        result = self.db.execute(
            update(ExamAttempt)
            .where(
                ExamAttempt.id == attempt_id,
                ExamAttempt.student_id == student_id,
                ExamAttempt.status == "in_progress",
                ExamAttempt.write_epoch == epoch,
                ExamAttempt.answers_version == base_version,
                ExamAttempt.deadline_at >= grace_floor,
                exists().where(User.id == ExamAttempt.student_id, User.is_active.is_(True)),
                exists().where(Exam.id == ExamAttempt.exam_id, Exam.status == "published"),
            )
            .values(
                answers=answers,
                answers_version=ExamAttempt.answers_version + 1,
                last_sync_at=now,
                last_seen_at=now,
                current_item=ExamAttempt.current_item if current_item is None else current_item,
                item_ms=ExamAttempt.item_ms if item_ms is None else item_ms,
                away_count=func.greatest(ExamAttempt.away_count, away_count),
                away_ms=func.greatest(ExamAttempt.away_ms, away_ms),
                fullscreen_exit_count=func.greatest(ExamAttempt.fullscreen_exit_count, fullscreen_exit_count),
                offline_count=func.greatest(ExamAttempt.offline_count, offline_count),
            )
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def touch(self, attempt_id: int, now: datetime, *, device_id: str | None = None) -> None:
        self.db.execute(
            update(ExamAttempt).where(ExamAttempt.id == attempt_id)
            .values(last_seen_at=now, device_id=func.coalesce(ExamAttempt.device_id, device_id))
            .execution_options(synchronize_session=False)
        )

    def take_over_write(self, *, attempt_id: int, student_id: int, device_id: str, now: datetime) -> int:
        """Chuyển quyền ghi sang thiết bị mới: tăng epoch để máy cũ bị từ chối ở lần lưu kế tiếp."""
        result = self.db.execute(
            update(ExamAttempt)
            .where(
                ExamAttempt.id == attempt_id, ExamAttempt.student_id == student_id,
                ExamAttempt.status == "in_progress",
                ExamAttempt.deadline_at > now,
                exists().where(User.id == ExamAttempt.student_id, User.is_active.is_(True)),
                exists().where(Exam.id == ExamAttempt.exam_id, Exam.status == "published"),
            )
            .values(write_epoch=ExamAttempt.write_epoch + 1, device_id=device_id, last_seen_at=now)
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    # ----- nộp bài và chốt -----
    def lock_attempt(self, attempt_id: int, student_id: int | None = None) -> ExamAttempt | None:
        """Khóa dòng lượt thi của CHÍNH em đó (không bao giờ khóa bảng kỳ thi dùng chung)."""
        stmt = select(ExamAttempt).where(ExamAttempt.id == attempt_id)
        if student_id is not None:
            stmt = stmt.where(ExamAttempt.student_id == student_id)
        return self.db.scalars(stmt.with_for_update().execution_options(populate_existing=True)).first()

    def get_answer_key(self, paper_id: int) -> ExamAnswerKey | None:
        """Đọc khóa đáp án để chấm, gọi sau khi đã khóa dòng lượt thi.

        Khóa chia sẻ: luôn đọc bản đã commit mới nhất (không lấy ảnh chụp cũ của giao dịch) và chờ nếu cô đang đổi
        đáp án. Nhiều bài nộp cùng lúc vẫn đọc song song được.
        """
        return self.db.scalars(
            select(ExamAnswerKey).where(ExamAnswerKey.paper_id == paper_id)
            .with_for_update(read=True).execution_options(populate_existing=True)
        ).first()

    def lock_attempts_of_paper(self, paper_id: int) -> list[ExamAttempt]:
        """Khóa mọi lượt thi của các kỳ dùng đề, kể cả lượt đang làm, theo thứ tự id.

        Khóa cả lượt đang làm để không bài nào được chốt bằng đáp án cũ trong lúc cô đổi đáp án.
        """
        return list(self.db.scalars(
            select(ExamAttempt)
            .join(Exam, Exam.id == ExamAttempt.exam_id)
            .where(Exam.paper_id == paper_id)
            .order_by(ExamAttempt.id)
            .with_for_update(of=ExamAttempt)
            .execution_options(populate_existing=True)
        ).all())

    def get_paper_id_for_attempt(self, exam_id: int) -> int | None:
        return self.db.scalar(select(Exam.paper_id).where(Exam.id == exam_id))

    def finalize(
        self, *, attempt_id: int, status: str, answers: dict[str, Any], now: datetime,
        request_id: str | None, receipt_code: str, digest: str, score: Any, max_score: Any,
    ) -> None:
        """Chuyển lượt sang đã nộp. Gọi trong giao dịch đã khóa dòng; WHERE status giữ nó chỉ chạy được một lần."""
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.id == attempt_id, ExamAttempt.status == "in_progress")
            .values(
                status=status, answers=answers, answers_version=ExamAttempt.answers_version + 1,
                submitted_at=now, submit_request_id=request_id, receipt_code=receipt_code,
                content_digest=digest, score=score, max_score=max_score,
            )
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            raise RuntimeError("Lượt thi không còn ở trạng thái đang làm khi chốt.")

    def lock_room_attempts(self, exam_id: int, ids: list[int]) -> list[ExamAttempt]:
        return list(self.db.scalars(
            select(ExamAttempt).where(ExamAttempt.exam_id == exam_id, ExamAttempt.id.in_(ids))
            .order_by(ExamAttempt.id).with_for_update().execution_options(populate_existing=True)
        ))

    def finalize_submissions(self, results, items, version):
        # Drive both batch updates from the supplied IDs. A status-index scan can
        # lock unrelated in-progress attempts even when only one ID is submitted.
        # JSON_EXTRACT preserves nested booleans and text. Never interpolate answer keys in SQL.
        payload = json.dumps([
            dict(id=r.attempt_id, code=r.receipt_code, digest=r.content_digest, score=str(r.score),
                 maximum=str(r.max_score), received=r.submitted_at.isoformat(sep=" "),
                 request=req.request_id, answers=req.answers)
            for r, (_, req, _) in zip(results, items, strict=True)
        ], ensure_ascii=False)
        changed = self.db.execute(text("""
            UPDATE JSON_TABLE(:payload, '$[*]' COLUMNS (
                pos FOR ORDINALITY, id INT PATH '$.id', code VARCHAR(16) PATH '$.code',
                digest CHAR(64) PATH '$.digest', score DECIMAL(6,2) PATH '$.score',
                maximum DECIMAL(6,2) PATH '$.maximum', received DATETIME(6) PATH '$.received',
                rid VARCHAR(64) PATH '$.request'
            )) AS batch
            STRAIGHT_JOIN exam_attempts AS a FORCE INDEX (PRIMARY) ON batch.id = a.id
            SET a.status = 'submitted', a.answers_version = a.answers_version + 1,
                a.answers = JSON_EXTRACT(:payload, CONCAT('$[', batch.pos - 1, '].answers')),
                a.submitted_at = batch.received, a.submit_request_id = batch.rid,
                a.receipt_code = batch.code, a.content_digest = batch.digest,
                a.score = batch.score, a.max_score = batch.maximum
            WHERE a.status = 'in_progress'
        """), {"payload": payload})
        if changed.rowcount != len(results):
            raise RuntimeError("Số bài nộp không khớp.")
        self.db.execute(insert(ExamGradeHistory), [
            dict(attempt_id=r.attempt_id, answer_key_version=version, score=r.score,
                 graded_at=r.submitted_at, reason="submit") for r in results
        ])

    def finalize_saved_batch(self, results, key_version: int, teacher_id: int, reasons: dict[int, str]):
        self._write_saved_batch(results, key_version, "teacher_force")
        self.db.execute(insert(ExamAttemptEvent), [
            dict(attempt_id=r.attempt_id, type="teacher_force_submit", server_at=r.submitted_at,
                 payload=dict(teacher_id=teacher_id, reason=reasons[r.attempt_id], receipt=r.receipt_code))
            for r in results
        ])

    def finalize_expired_batch(self, results, key_version: int):
        self._write_saved_batch(results, key_version, "auto_submit")

    def _write_saved_batch(self, results, key_version: int, reason: str):
        # The locked answers are already stored. Only the grading and receipt fields change.
        now = results[0].submitted_at
        payload = json.dumps([dict(id=r.attempt_id, code=r.receipt_code, digest=r.content_digest,
                                   score=str(r.score), maximum=str(r.max_score)) for r in results])
        # Same batch-first lock order as finalize_submissions.
        changed = self.db.execute(text("""
            UPDATE JSON_TABLE(:payload, '$[*]' COLUMNS (
                id INT PATH '$.id', code VARCHAR(16) PATH '$.code', digest CHAR(64) PATH '$.digest',
                score DECIMAL(6,2) PATH '$.score', maximum DECIMAL(6,2) PATH '$.maximum'
            )) AS batch
            STRAIGHT_JOIN exam_attempts AS a FORCE INDEX (PRIMARY) ON batch.id = a.id
            SET a.status = 'auto_submitted', a.answers_version = a.answers_version + 1,
                a.submitted_at = :now, a.submit_request_id = NULL, a.receipt_code = batch.code,
                a.content_digest = batch.digest, a.score = batch.score, a.max_score = batch.maximum
            WHERE a.status = 'in_progress'
        """), {"payload": payload, "now": now})
        if changed.rowcount != len(results):
            raise RuntimeError("Số lượt được chốt không khớp.")
        self.db.execute(insert(ExamGradeHistory), [
            dict(attempt_id=r.attempt_id, answer_key_version=key_version, score=r.score,
                 graded_at=now, reason=reason) for r in results
        ])

    def replace_final_answers(
        self, *, attempt_id: int, answers: dict[str, Any], digest: str, score: Any, max_score: Any,
    ) -> int:
        """Cô chấp nhận bản nộp muộn: bản đó thành bài chính thức. Chỉ với lượt đã chốt; giữ nguyên mã biên nhận."""
        result = self.db.execute(
            update(ExamAttempt)
            .where(ExamAttempt.id == attempt_id, ExamAttempt.status != "in_progress")
            .values(
                answers=answers, answers_version=ExamAttempt.answers_version + 1, content_digest=digest,
                score=score, max_score=max_score,
            )
            .execution_options(synchronize_session=False)
        )
        return result.rowcount

    def add_grade_history(
        self, *, attempt_id: int, key_version: int, score: Any, now: datetime, reason: str
    ) -> None:
        self.db.add(
            ExamGradeHistory(
                attempt_id=attempt_id, answer_key_version=key_version, score=score,
                graded_at=now, reason=reason,
            )
        )

    def add_late_submission(
        self, *, attempt_id: int, answers: dict[str, Any], now: datetime, reason: str
    ) -> None:
        self.db.add(
            ExamLateSubmission(
                attempt_id=attempt_id, answers=answers, received_at=now, reason=reason,
                decision="pending",
            )
        )

    # ----- quét chốt -----
    def lock_expired_attempt_ids(
        self, *, cutoff: datetime, limit: int, exclude: set[int] | None = None
    ) -> list[int]:
        """Khóa tối đa `limit` lượt quá hạn. SKIP LOCKED: lượt đang được em nộp hoặc người quét khác giữ thì bỏ qua.

        `exclude`: lượt đã lỗi trong lần quét này, để vòng sau lấy lượt khác thay vì lặp lại đúng lượt lỗi.
        """
        conditions = [ExamAttempt.status == "in_progress", ExamAttempt.deadline_at < cutoff]
        if exclude:
            conditions.append(ExamAttempt.id.not_in(exclude))
        rows = self.db.execute(
            select(ExamAttempt.id)
            .where(*conditions)
            .order_by(ExamAttempt.id)
            .limit(limit)
            .with_for_update(skip_locked=True)
        ).all()
        return [r[0] for r in rows]

    def get_locked_attempts(self, ids: list[int]) -> list[ExamAttempt]:
        return list(self.db.scalars(select(ExamAttempt).where(ExamAttempt.id.in_(ids))
                                    .order_by(ExamAttempt.id).with_for_update()
                                    .execution_options(populate_existing=True)))

    # ----- sự kiện từ trình duyệt -----
    def event_cursor(self, attempt_id: int):
        return self.db.execute(
            select(func.count(), func.coalesce(func.max(ExamAttemptEvent.client_seq), 0))
            .where(ExamAttemptEvent.attempt_id == attempt_id)
        ).one()

    def add_event(
        self, *, attempt_id: int, type: str, now: datetime, client_seq: int | None = None,
        client_offset_ms: int | None = None, payload: dict[str, Any] | None = None,
    ) -> None:
        self.db.add(
            ExamAttemptEvent(
                attempt_id=attempt_id, type=type, client_seq=client_seq,
                client_offset_ms=client_offset_ms, server_at=now, payload=payload,
            )
        )
