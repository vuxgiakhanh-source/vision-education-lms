"""Điều phối lượt thi: bắt đầu, lưu, nộp, quét chốt, chuyển quyền ghi.

Quy tắc (docs/design/exam-room-concurrency.md):
- Máy chủ quyết định đúng/sai: hạn nộp, quyền ghi, trạng thái lượt đều kiểm trong chính câu lệnh ghi.
- Mọi thao tác ghi lặp lại được: gửi lại cùng yêu cầu cho ra cùng kết quả.
- Đường nộp tay và đường quét tự động dùng CÙNG MỘT hàm chốt để chỉ có một nguồn quy tắc.
- Không bao giờ mất đáp án: chấm lỗi thì lượt vẫn ở trạng thái đang làm với đáp án đã lưu, để thử lại.
"""

from __future__ import annotations

import json
import secrets
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError

from app.core.clock import center_local_now
from app.core.logger import logger
from app.models.exam import Exam
from app.models.exam_attempt import ExamAttempt
from app.models.exam_paper import ExamAnswerKey
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.domain.answers import validate_answers, validate_progress_item
from app.modules.exams.domain.deadline import (
    DEFAULT_GRACE_SECONDS,
    can_enter,
    compute_deadline,
    grace_floor,
    is_within_grace,
)
from app.modules.exams.domain.errors import (
    AttemptClosed,
    EpochMismatch,
    NotAllowedToEnter,
    RequestIdReused,
    VersionConflict,
)
from app.modules.exams.domain.grading import DEFAULT_SCORING, GradeResult, grade
from app.modules.exams.domain.monitor import (
    ALLOWED_EVENT_TYPES,
    MAX_EVENT_PAYLOAD_BYTES,
    MAX_EVENTS_PER_ATTEMPT,
    MAX_EVENTS_PER_REQUEST,
)
from app.modules.exams.domain.receipt import content_digest, new_receipt_code
from app.modules.notifications.student import exam_notice

# Máy khác đang ghi và còn "sống" trong khoảng này thì không tự chiếm quyền, phải để em xác nhận.
TAKEOVER_IDLE_SECONDS = 60
RECEIPT_RETRIES = 5
# Số bản đến muộn tối đa giữ cho một lượt đã bị hệ thống hoặc giáo viên chốt (mỗi bản khác nội dung).
MAX_LATE_COPIES = 5


@dataclass
class AttemptView:
    id: int
    started_at: datetime
    deadline_at: datetime
    status: str
    answers: dict[str, Any]
    answers_version: int
    # None khi máy này phải xác nhận chuyển máy trước (take_over); máy chưa có epoch thì không ghi được.
    write_epoch: int | None
    device_id: str | None
    shuffle_seed: int | None
    receipt_code: str | None
    shuffle_version: int = 0
    takeover_required: bool = False
    # Bộ đếm rời màn hình máy chủ đang giữ: máy mới hoặc tab mới đếm tiếp từ đây, không về 0.
    integrity: dict[str, int] = field(default_factory=dict)


@dataclass
class SubmitResult:
    attempt_id: int
    status: str
    receipt_code: str
    submitted_at: datetime
    content_digest: str
    score: Any
    max_score: Any
    late: bool = False
    replayed: bool = False


@dataclass
class Progress:
    """Số liệu cho cô theo dõi, do trình duyệt báo. Chỉ để cân nhắc, không dùng để trừ điểm."""

    current_item: str | None = None
    item_ms: dict[str, int] | None = None
    away_count: int = 0
    away_ms: int = 0
    fullscreen_exit_count: int = 0
    offline_count: int = 0


class AttemptService:
    def __init__(
        self,
        repo: AttemptRepository,
        now_fn: Callable[[], datetime] = center_local_now,
        grace_seconds: int = DEFAULT_GRACE_SECONDS,
    ) -> None:
        self.repo = repo
        self.db = repo.db
        self.now_fn = now_fn
        self.grace_seconds = grace_seconds

    # ----- bắt đầu hoặc tiếp tục -----
    def start_first_group(self, exam_id: int, devices: dict[int, str]) -> dict[int, AttemptView]:
        """Only new entrants. Existing attempts still follow start() for device ownership."""
        try:
            with self.db.begin():
                exam = self.repo.lock_start_window(exam_id)
                now = self.now_fn()
                if not exam or exam.status != "published" or not can_enter(now, exam.opens_at, exam.closes_at):
                    return {}
                eligible = self.repo.first_time_participants(exam_id, list(devices))
                if not eligible:
                    return {}
                seeds = {uid: secrets.randbits(62) for uid in sorted(eligible)}
                deadline = compute_deadline(now, exam.closes_at, exam.duration_minutes)
                rows = self.repo.insert_first_attempts(exam_id, now, deadline, devices, seeds)
                return {row.student_id: self._view(row) for row in rows}
        except IntegrityError as exc:
            # Another worker inserted a first attempt. Roll back this group and re-read individually.
            if exc.orig.args[0] != 1062:
                raise
            return {}

    def start(self, exam_id: int, student_id: int, device_id: str | None = None) -> AttemptView:
        now = self.now_fn()
        exam = self.repo.get_exam_for_participant(exam_id, student_id)
        if exam is None or exam.status != "published":
            raise NotAllowedToEnter("Không có tên trong kỳ thi hoặc kỳ thi chưa mở.")

        attempt = self.repo.get_current_attempt(exam_id, student_id)
        if attempt is None:
            exam = self.repo.lock_start_window(exam_id, student_id)
            now = self.now_fn()
            if not exam or exam.status != "published" or not can_enter(now, exam.opens_at, exam.closes_at):
                self.db.rollback()
                raise NotAllowedToEnter("Ngoài khung giờ vào phòng thi.")
            self.repo.create_first_attempt_if_absent(
                exam_id=exam_id, student_id=student_id, now=now,
                deadline_at=compute_deadline(now, exam.closes_at, exam.duration_minutes),
                device_id=device_id, shuffle_seed=secrets.randbits(62),
            )
            attempt = self.repo.get_current_attempt(exam_id, student_id, for_update=True)
        else:
            attempt = self.repo.lock_attempt(attempt.id, student_id)
        if attempt is None:
            self.db.rollback()
            raise NotAllowedToEnter("Không tìm thấy lượt thi.")
        if attempt.status != "in_progress":
            view = self._view(attempt)
            self.db.rollback()
            return view
        if now >= attempt.deadline_at:
            self.db.rollback()
            raise NotAllowedToEnter("Lượt thi của bạn đã hết giờ.")
        # Xét đổi máy bằng last_seen_at CŨ, trước khi làm mới. Máy lạ không được làm mới dấu hiệu "còn sống"
        # của máy đang giữ quyền, nếu không máy thứ hai nào cũng thấy máy đầu vừa hoạt động.
        other_device = bool(device_id) and bool(attempt.device_id) and attempt.device_id != device_id
        if other_device:
            first_alive = (
                attempt.last_seen_at is not None
                and now - attempt.last_seen_at < timedelta(seconds=TAKEOVER_IDLE_SECONDS)
            )
            if first_alive:
                # Máy đầu còn hoạt động: em phải xác nhận chuyển máy. Không trả epoch để máy này chưa ghi được.
                view = self._view(attempt, takeover_required=True)
                self.db.rollback()
                return view
            # Máy đầu đã im lâu (mất mạng, hết pin): chuyển quyền ghi luôn. Tăng epoch để máy cũ có tỉnh lại
            # cũng bị từ chối, bảo đảm mỗi lúc chỉ một máy ghi.
            updated = self.repo.take_over_write(
                attempt_id=attempt.id, student_id=student_id, device_id=device_id, now=now,
            )
            if updated != 1:
                self.db.rollback()
                raise AttemptClosed("Lượt thi không còn đang làm.")
        else:
            self.repo.touch(attempt.id, now, device_id=device_id)
        view = self._view(self.repo.lock_attempt(attempt.id, student_id))
        self.db.commit()
        return view

    def take_over(self, attempt_id: int, student_id: int, device_id: str) -> AttemptView:
        """Em xác nhận chuyển sang máy này. Máy cũ gửi epoch cũ sẽ bị từ chối."""
        if not self.repo.is_student_active(student_id):
            self.db.rollback()
            raise NotAllowedToEnter("Tài khoản đã bị khóa.")
        updated = self.repo.take_over_write(
            attempt_id=attempt_id, student_id=student_id, device_id=device_id, now=self.now_fn()
        )
        if updated != 1:
            self.db.rollback()
            raise AttemptClosed("Lượt thi không còn đang làm.")
        view = self._view(self.repo.lock_attempt(attempt_id, student_id))
        self.db.commit()
        return view

    # ----- lưu bài -----
    def sync(
        self, attempt_id: int, student_id: int, *, epoch: int, base_version: int,
        answers: dict[str, Any], progress: Progress | None = None,
        previous_answers: dict[str, Any] | None = None,
    ) -> int:
        """Lưu toàn bộ đáp án. Trả answers_version mới. Ném lỗi nghiệp vụ nếu không ghi được."""
        validate_answers(answers)
        p = progress or Progress()
        validate_progress_item(p.current_item, p.item_ms)
        now = self.now_fn()
        if previous_answers is not None:
            # A final save can overtake an autosave. Advance only over that exact
            # snapshot, with the usual epoch, ownership and deadline checks below.
            validate_answers(previous_answers)
            current = self.repo.lock_attempt(attempt_id, student_id)
            if current is not None and current.write_epoch == epoch:
                if (current.answers_version == base_version + 1
                        and current.answers == previous_answers and current.answers != answers):
                    base_version += 1
                elif current.answers_version == base_version + 2 and current.answers == answers:
                    # Lost response to the final save: let the normal replay check
                    # acknowledge it without advancing the stored version.
                    base_version += 1
        matched = self.repo.save_answers(
            attempt_id=attempt_id, student_id=student_id, epoch=epoch, base_version=base_version,
            answers=answers, now=now, grace_floor=grace_floor(now, self.grace_seconds),
            current_item=p.current_item, item_ms=p.item_ms, away_count=p.away_count,
            away_ms=p.away_ms, fullscreen_exit_count=p.fullscreen_exit_count,
            offline_count=p.offline_count,
        )
        if matched == 1:
            self.db.commit()
            return base_version + 1
        self.db.rollback()
        return self._explain_failed_save(attempt_id, student_id, epoch, base_version, answers, now)

    def _explain_failed_save(
        self, attempt_id: int, student_id: int, epoch: int, base_version: int,
        answers: dict[str, Any], now: datetime,
    ) -> int:
        """Một truy vấn chẩn đoán (đường hiếm) để chọn đúng lỗi. Trả version nếu thực ra đã lưu thành công."""
        attempt = self.repo.get_attempt(attempt_id)
        if attempt is None or attempt.student_id != student_id:
            raise NotAllowedToEnter("Không tìm thấy lượt thi.")
        if not self.repo.is_student_active(student_id):
            raise NotAllowedToEnter("Tài khoản đã bị khóa.")
        if self.repo.get_exam_status(attempt.exam_id) != "published":
            raise NotAllowedToEnter("Kỳ thi không còn mở.")
        if attempt.status != "in_progress":
            raise AttemptClosed("Bài đã nộp.", receipt_code=attempt.receipt_code)
        if not is_within_grace(now, attempt.deadline_at, self.grace_seconds):
            raise AttemptClosed("Đã quá hạn nộp.")
        if attempt.write_epoch != epoch:
            raise EpochMismatch("Thiết bị khác đang giữ quyền ghi.")
        if attempt.answers_version != base_version:
            # Phản hồi lần lưu trước bị mất, máy gửi lại đúng nội dung: coi như đã thành công.
            if attempt.answers_version == base_version + 1 and attempt.answers == answers:
                return attempt.answers_version
            raise VersionConflict(attempt.answers, attempt.answers_version)
        raise RuntimeError("Lưu bài thất bại mà không tìm ra lý do.")

    # ----- nộp bài -----
    def submit_group(self, items):
        """Fast path for independent, on-time submissions to one exam only.

        Return None to retry through the single-submit rules after releasing all locks.
        Never infer identity from the request order or use a cached key.
        """
        ids = {claims.attempt_id for claims, _, _ in items}
        if not ids or len(ids) != len(items):
            return None
        for _, request, _ in items:
            validate_answers(request.answers)
        rows = {row.id: row for row in self.repo.get_locked_attempts(sorted(ids))}
        if len(rows) != len(ids) or len({row.exam_id for row in rows.values()}) != 1:
            return None
        for claims, request, now in items:
            row = rows[claims.attempt_id]
            if (row.student_id != claims.student_id or row.write_epoch != request.epoch
                    or row.status != "in_progress"
                    or not is_within_grace(now, row.deadline_at, self.grace_seconds)):
                return None
        first = rows[items[0][0].attempt_id]
        contexts = self.repo.submission_contexts(first.exam_id, [r.student_id for r in rows.values()])
        if any(r.student_id not in contexts or not contexts[r.student_id].active
               or contexts[r.student_id].status != "published" for r in rows.values()):
            return None
        key = self.repo.get_answer_key(contexts[first.student_id].paper_id)
        if key is None:
            return None
        results = []
        # One statement for the locked attempts, one for history. On collision the
        # caller rolls back both before retrying with the individual receipt rules.
        for claims, request, now in items:
            graded = grade(key.key, key.scoring or DEFAULT_SCORING, request.answers)
            results.append(SubmitResult(
                attempt_id=claims.attempt_id, status="submitted", receipt_code=new_receipt_code(),
                submitted_at=now, content_digest=content_digest(request.answers),
                score=graded.score, max_score=graded.max_score,
            ))
        self.repo.finalize_submissions(results, items, key.version)
        return results

    def submit(
        self, attempt_id: int, student_id: int, *, epoch: int, answers: dict[str, Any], request_id: str
    ) -> SubmitResult:
        validate_answers(answers)
        now = self.now_fn()
        attempt = self.repo.lock_attempt(attempt_id, student_id)  # mở giao dịch, khóa dòng của chính em
        if attempt is None:
            self.db.rollback()
            raise NotAllowedToEnter("Không tìm thấy lượt thi.")
        digest = content_digest(answers)

        if attempt.submit_request_id == request_id and attempt.status != "in_progress":
            try:
                return self._replay(attempt, request_id, digest)
            finally:
                self.db.rollback()
        context = self.repo.submission_context(attempt.exam_id, student_id)
        if context is not None and not context.active:
            self.db.rollback()
            raise NotAllowedToEnter("Tài khoản đã bị khóa.")
        if context is None or context.status != "published":
            self.db.rollback()
            raise NotAllowedToEnter("Kỳ thi không còn mở.")
        if attempt.write_epoch != epoch:
            self.db.rollback()
            raise EpochMismatch("Thiết bị khác đang giữ quyền ghi.")

        late = not is_within_grace(now, attempt.deadline_at, self.grace_seconds)
        if attempt.status != "in_progress":
            # now is the server receipt time captured before queueing. Only a sweep
            # may yield to that submission, never a teacher's forced close or decision.
            if (not late and attempt.status == "auto_submitted" and attempt.submit_request_id is None
                    and self.repo.was_swept(attempt.id)):
                return self._submit_after_sweep(attempt, context.paper_id, answers, digest, request_id, now)
            return self._keep_late_copy(attempt, answers, digest, now)

        if late:
            # Bài chính thức là bản đã đồng bộ gần nhất; phần đến muộn lưu riêng cho cô quyết định.
            self.repo.add_late_submission(
                attempt_id=attempt.id, answers=answers, now=now, reason="submitted_after_grace"
            )
            final_answers, status = dict(attempt.answers or {}), "auto_submitted"
        else:
            final_answers, status = answers, "submitted"
        try:
            result = self._grade_and_finalize(
                attempt, final_answers, status, request_id, now, reason="submit", paper_id=context.paper_id
            )
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        result.late = late
        return result

    def _submit_after_sweep(self, attempt, paper_id, answers, digest, request_id, received):
        """Correct the locked result in place. Preserve the receipt and both grading records."""
        try:
            key = self.repo.get_answer_key(paper_id)
            if key is None:
                raise RuntimeError(f"Thiếu khóa đáp án cho kỳ thi {attempt.exam_id}.")
            result = self.grade_and_record(attempt_id=attempt.id, key_row=key, answers=answers,
                                           now=received, reason="submit_after_sweep")
            self.repo.retire_pending_copies(attempt.id, "superseded_by_submit")
            attempt.status = "submitted"
            attempt.answers = answers
            attempt.answers_version += 1
            attempt.content_digest = digest
            attempt.submit_request_id = request_id
            attempt.submitted_at = received
            attempt.score, attempt.max_score = result.score, result.max_score
            receipt = SubmitResult(attempt.id, "submitted", attempt.receipt_code, received,
                                   digest, result.score, result.max_score)
            self.db.commit()
            return receipt
        except Exception:
            self.db.rollback()
            raise

    def _replay(self, attempt: Any, request_id: str, digest: str) -> SubmitResult:
        """Lượt đã nộp: cùng request_id và cùng nội dung thì trả lại đúng biên nhận (gửi lặp vô hại).

        Nộp sau ân hạn thì bài chính thức là bản đã đồng bộ, còn bản em gửi nằm ở phần đến muộn. Gửi lại đúng
        bản đó (mất phản hồi lần trước) cũng phải nhận lại biên nhận, nên so cả với các bản đến muộn.
        """
        if attempt.submit_request_id == request_id:
            late = attempt.content_digest != digest
            if late and digest not in self._late_digests(attempt.id):
                raise RequestIdReused("Cùng mã yêu cầu nhưng nội dung khác.")
            return SubmitResult(
                attempt_id=attempt.id, status=attempt.status, receipt_code=attempt.receipt_code,
                submitted_at=attempt.submitted_at, content_digest=attempt.content_digest,
                score=attempt.score, max_score=attempt.max_score, late=late, replayed=True,
            )
        raise AttemptClosed("Bài đã được nộp trước đó.", receipt_code=attempt.receipt_code)

    def _late_digests(self, attempt_id: int) -> set[str]:
        return {content_digest(answers) for answers in self.repo.late_submission_answers(attempt_id)}

    def _keep_late_copy(self, attempt: Any, answers: dict[str, Any], digest: str, now: datetime) -> SubmitResult:
        """Lượt đã chốt mà em vẫn gửi bài (thường do mất mạng lúc hết giờ).

        Em tự nộp rồi thì từ chối như cũ. Lượt do hệ thống hoặc giáo viên chốt thì giữ bản em gửi làm phần đến
        muộn để cô quyết định, rồi trả biên nhận của bài chính thức. Gửi lại cùng nội dung không tạo bản thứ hai.
        """
        if attempt.status != "auto_submitted":
            self.db.rollback()
            raise AttemptClosed("Bài đã được nộp trước đó.", receipt_code=attempt.receipt_code)
        digests = self._late_digests(attempt.id)
        if digest not in digests and digest != attempt.content_digest:
            if len(digests) >= MAX_LATE_COPIES:
                self.db.rollback()
                raise AttemptClosed("Đã nhận đủ số bản nộp muộn cho lượt này.", receipt_code=attempt.receipt_code)
            self.repo.add_late_submission(
                attempt_id=attempt.id, answers=answers, now=now, reason="received_after_close"
            )
        self.db.commit()
        return SubmitResult(
            attempt_id=attempt.id, status=attempt.status, receipt_code=attempt.receipt_code,
            submitted_at=attempt.submitted_at, content_digest=attempt.content_digest,
            score=attempt.score, max_score=attempt.max_score, late=True,
        )

    def current_deadline(self, attempt_id: int, student_id: int) -> datetime:
        """Hạn nộp hiện tại của lượt, để router cấp lại token lượt thi khi giáo viên đã gia hạn."""
        # Avoid fetching the saved answers and progress JSON again after every sync.
        try:
            deadline = self.repo.deadline(attempt_id, student_id)
            if deadline is None:
                raise NotAllowedToEnter("Không tìm thấy lượt thi.")
            return deadline
        finally:
            self.db.rollback()

    def _grade_and_finalize(
        self, attempt: Any, final_answers: dict[str, Any], status: str,
        request_id: str | None, now: datetime, *, reason: str, paper_id: int | None = None,
    ) -> SubmitResult:
        """MỘT hàm chốt cho cả nộp tay và quét tự động. Gọi trong giao dịch đã khóa dòng lượt thi."""
        key_row = self.repo.get_answer_key(paper_id) if paper_id is not None else self.answer_key_for(attempt.exam_id)
        if key_row is None:
            # Kỳ thi đã phát hành thì phải có khóa. Thiếu thì dừng, lượt giữ nguyên để thử lại, không mất bài.
            raise RuntimeError(f"Thiếu khóa đáp án cho kỳ thi {attempt.exam_id}.")
        result = self.grade_and_record(
            attempt_id=attempt.id, key_row=key_row, answers=final_answers, now=now, reason=reason
        )
        digest = content_digest(final_answers)

        for attempt_no in range(RECEIPT_RETRIES):
            code = new_receipt_code()
            try:
                with self.db.begin_nested():  # điểm lưu: trùng mã biên nhận thì thử mã khác, không bỏ cả giao dịch
                    self.repo.finalize(
                        attempt_id=attempt.id, status=status, answers=final_answers, now=now,
                        request_id=request_id, receipt_code=code, digest=digest,
                        score=result.score, max_score=result.max_score,
                    )
                break
            except IntegrityError:
                if attempt_no == RECEIPT_RETRIES - 1:
                    raise
        return SubmitResult(
            attempt_id=attempt.id, status=status, receipt_code=code, submitted_at=now,
            content_digest=digest, score=result.score, max_score=result.max_score,
        )

    # ----- chấm điểm: MỘT chỗ cho nộp bài, quét chốt, nhận bài muộn và chấm lại khi cô đổi đáp án -----
    def answer_key_for(self, exam_id: int) -> ExamAnswerKey | None:
        """Đáp án hiện hành của kỳ thi. Gọi sau khi đã khóa dòng lượt thi (thứ tự khóa: lượt → đáp án)."""
        paper_id = self.repo.get_paper_id_for_attempt(exam_id)
        return self.repo.get_answer_key(paper_id) if paper_id else None

    def grade_and_record(
        self, *, attempt_id: int, key_row: ExamAnswerKey, answers: dict[str, Any], now: datetime, reason: str,
    ) -> GradeResult:
        """Chấm theo đáp án và thang của key_row rồi thêm một dòng lịch sử chấm. Ghi điểm lên lượt do luồng gọi."""
        result = grade(key_row.key, key_row.scoring or DEFAULT_SCORING, answers)
        self.repo.add_grade_history(
            attempt_id=attempt_id, key_version=key_row.version, score=result.score, now=now, reason=reason
        )
        return result

    def lock_attempts_of_paper(self, paper_id: int) -> list[ExamAttempt]:
        """Khóa mọi lượt thi dùng đề trước khi khóa dòng đáp án để đổi đáp án (cùng thứ tự lượt → đáp án)."""
        return self.repo.lock_attempts_of_paper(paper_id)

    def regrade(self, attempts: list[ExamAttempt], key_row: ExamAnswerKey, now: datetime) -> int:
        """Chấm lại các lượt đã chốt theo đáp án mới. Lượt đang làm sẽ được chấm khi nộp."""
        regraded = 0
        changed = {}
        for attempt in attempts:
            if attempt.status == "in_progress":
                continue
            result = self.grade_and_record(
                attempt_id=attempt.id, key_row=key_row, answers=attempt.answers or {}, now=now,
                reason="answer_key_changed",
            )
            if (attempt.score, attempt.max_score) != (result.score, result.max_score):
                changed.setdefault(attempt.exam_id, set()).add(attempt.student_id)
            attempt.score, attempt.max_score = result.score, result.max_score
            regraded += 1
        for exam_id, students in changed.items():
            exam = self.db.get(Exam, exam_id)
            if exam and exam.status == "published":
                exam_notice(self.db, exam, "Điểm bài thi đã thay đổi", ids=students, results=True)
        return regraded

    # ----- quét chốt các lượt quá hạn -----
    def sweep(self, batch_size: int = 100, *, after_commit: Callable[[int], None] | None = None) -> int:
        """Chốt mọi lượt quá hạn bằng bản đáp án đã đồng bộ. Trả số lượt đã chốt. Chạy lặp lại vô hại.

        MySQL chốt chung các lượt của cùng kỳ thi. Nếu một nhóm lỗi, thử lại từng lượt trong điểm lưu riêng.
        Một lượt lỗi (ví dụ kỳ thi thiếu khóa đáp án) chỉ được ghi log
        và bỏ qua trong lần quét này; lượt đó vẫn ở trạng thái đang làm với đáp án đã lưu để chốt lại sau,
        còn các lượt khác vẫn được chốt. Trước đây một lượt lỗi làm hỏng cả lô và chặn mọi kỳ thi.
        """
        finalized = 0
        skipped: set[int] = set()
        while True:
            now = self.now_fn()
            ids = self.repo.lock_expired_attempt_ids(
                cutoff=now - timedelta(seconds=self.grace_seconds), limit=batch_size, exclude=skipped
            )
            if not ids:
                self.db.rollback()
                return finalized
            done_in_batch = 0
            try:
                completed = self._sweep_locked_groups(ids, now) if self.db.get_bind().dialect.name == "mysql" else set()
                done_in_batch += len(completed)
                for attempt_id in ids:
                    if attempt_id in completed:
                        continue
                    attempt = self.repo.get_attempt(attempt_id)
                    if attempt is None or attempt.status != "in_progress":
                        continue
                    try:
                        with self.db.begin_nested():
                            self._grade_and_finalize(
                                attempt, dict(attempt.answers or {}), "auto_submitted", None, now,
                                reason="auto_submit",
                            )
                    except Exception as exc:  # noqa: BLE001 - một lượt lỗi không được chặn các lượt khác
                        skipped.add(attempt_id)
                        logger.error(
                            "Không tự chốt được lượt thi {} (kỳ thi {}): {}",
                            attempt_id, attempt.exam_id, type(exc).__name__,
                        )
                        continue
                    done_in_batch += 1
                self.db.commit()
            except Exception:
                self.db.rollback()
                raise
            finalized += done_in_batch
            if done_in_batch and after_commit is not None:
                after_commit(done_in_batch)
            if len(ids) < batch_size:
                return finalized

    def _sweep_locked_groups(self, ids: list[int], now: datetime) -> set[int]:
        groups = defaultdict(list)
        for attempt in self.repo.get_locked_attempts(ids):
            groups[attempt.exam_id].append(attempt)
        completed = set()
        for exam_id, attempts in groups.items():
            if len(attempts) < 2:
                continue
            try:
                key = self.answer_key_for(exam_id)
                if key is None:
                    continue
                results = self._grade_saved_results(attempts, key, now)
                with self.db.begin_nested():
                    self.repo.finalize_expired_batch(results, key.version)
            except Exception as exc:  # noqa: BLE001 - keep the per-attempt fallback
                logger.warning("Không chốt được theo nhóm kỳ thi {}: {}. Thử từng lượt.", exam_id, type(exc).__name__)
                continue
            completed.update(attempt.id for attempt in attempts)
        return completed

    # ----- trợ giúp -----
    @staticmethod
    def _view(attempt: Any, takeover_required: bool = False) -> AttemptView:
        return AttemptView(
            id=attempt.id, started_at=attempt.started_at, deadline_at=attempt.deadline_at, status=attempt.status,
            answers=dict(attempt.answers or {}), answers_version=attempt.answers_version,
            write_epoch=None if takeover_required else attempt.write_epoch, device_id=attempt.device_id,
            shuffle_seed=attempt.shuffle_seed, receipt_code=attempt.receipt_code, shuffle_version=attempt.shuffle_version,
            takeover_required=takeover_required,
            integrity={
                "away_count": attempt.away_count or 0, "away_ms": attempt.away_ms or 0,
                "fullscreen_exit_count": attempt.fullscreen_exit_count or 0, "offline_count": attempt.offline_count or 0,
            },
        )

    # ----- chốt theo yêu cầu của giáo viên -----
    def finalize_saved_batch(self, attempts: list[ExamAttempt], teacher_id: int, reasons: dict[int, str]):
        """Caller holds the attempt and exam locks and commits the entire group."""
        key = self.answer_key_for(attempts[0].exam_id)
        if key is None:
            raise RuntimeError("Thiếu khóa đáp án khi chốt bài.")
        results = self._grade_saved_results(attempts, key, self.now_fn())
        for retry in range(RECEIPT_RETRIES):
            try:
                with self.db.begin_nested():
                    self.repo.finalize_saved_batch(results, key.version, teacher_id, reasons)
                return results
            except IntegrityError:
                if retry == RECEIPT_RETRIES - 1:
                    raise
                for result in results:
                    result.receipt_code = new_receipt_code()

    @staticmethod
    def _grade_saved_results(attempts, key, now):
        results = []
        for attempt in attempts:
            answers = attempt.answers or {}
            result = grade(key.key, key.scoring or DEFAULT_SCORING, answers)
            results.append(SubmitResult(attempt.id, "auto_submitted", new_receipt_code(), now,
                                        content_digest(answers), result.score, result.max_score))
        return results

    def force_submit(
        self, attempt_id: int, *, reason: str = "teacher_force", audit: Callable[[SubmitResult], None] | None = None
    ) -> SubmitResult:
        """Buộc nộp một lượt bằng bản đáp án đã đồng bộ. Dùng CÙNG hàm chốt với nộp tay và quét tự động.

        `audit` ghi nhật ký của người ra lệnh trong CÙNG transaction: có bài nộp thay thì chắc chắn có dòng nhật ký.
        """
        now = self.now_fn()
        attempt = self.repo.lock_attempt(attempt_id)
        if attempt is None:
            self.db.rollback()
            raise NotAllowedToEnter("Không tìm thấy lượt thi.")
        if attempt.status != "in_progress":
            receipt = attempt.receipt_code
            self.db.rollback()
            raise AttemptClosed("Lượt thi đã được nộp.", receipt_code=receipt)
        try:
            result = self._grade_and_finalize(
                attempt, dict(attempt.answers or {}), "auto_submitted", None, now, reason=reason
            )
            if audit is not None:
                audit(result)
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return result

    # ----- sự kiện do trình duyệt báo -----
    def record_events(self, attempt_id: int, student_id: int, events: list[dict[str, Any]],
                      integrity: dict[str, int] | None = None) -> int:
        """Ghi nhật ký sự kiện (rời màn hình, thoát toàn màn hình, mất mạng...). Trả số sự kiện đã ghi.

        Gửi lại cùng lô vô hại: sự kiện có client_seq đã ghi bị bỏ qua. Loại sự kiện nằm trong danh sách đóng,
        mỗi lô tối đa MAX_EVENTS_PER_REQUEST sự kiện và mỗi lượt tối đa MAX_EVENTS_PER_ATTEMPT để không ai nhét đầy bảng.
        """
        now = self.now_fn()
        # Khóa dòng lượt thi để hai lô gửi song song (tab gửi lại khi mất mạng) không cùng đọc một client_seq cũ
        # rồi cùng ghi trùng sự kiện. Lưu bài cũng chạm dòng này nhưng chỉ giữ khóa vài mili giây.
        attempt = self.repo.lock_attempt(attempt_id, student_id)
        if attempt is None:
            self.db.rollback()
            raise NotAllowedToEnter("Không tìm thấy lượt thi.")
        if not self.repo.is_student_active(student_id):
            self.db.rollback()
            raise NotAllowedToEnter("Tài khoản đã bị khóa.")
        if self.repo.get_exam_status(attempt.exam_id) != "published":
            self.db.rollback()
            raise NotAllowedToEnter("Kỳ thi không còn mở.")
        count, last_seq = self.repo.event_cursor(attempt_id)
        room = MAX_EVENTS_PER_ATTEMPT - count
        written = 0
        for event in events[:MAX_EVENTS_PER_REQUEST]:
            if written >= room:
                break
            kind = event.get("type")
            payload = event.get("payload")
            if kind not in ALLOWED_EVENT_TYPES:
                continue
            if payload is not None and len(json.dumps(payload, ensure_ascii=False)) > MAX_EVENT_PAYLOAD_BYTES:
                continue
            seq = event.get("seq")
            if type(seq) is int:
                if seq <= last_seq:
                    continue
                last_seq = seq
            else:
                seq = None
            offset = event.get("offset_ms")
            self.repo.add_event(
                attempt_id=attempt_id, type=kind, now=now, client_seq=seq,
                client_offset_ms=offset if type(offset) is int else None, payload=payload,
            )
            written += 1
        if ((written or not events) and integrity and attempt.status == "in_progress"
                and attempt.write_epoch == integrity["epoch"] and now < attempt.deadline_at):
            for counter in ("away_count", "away_ms", "fullscreen_exit_count", "offline_count"):
                setattr(attempt, counter, max(getattr(attempt, counter), integrity[counter]))
        self.db.commit()
        return written
