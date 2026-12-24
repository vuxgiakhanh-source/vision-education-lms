"""Thao tác của giáo viên lên phòng thi: gia hạn, buộc nộp, mở lại, mở lượt mới.

Nguyên tắc:
- Thao tác lên bài được ghi nhật ký (ai, lúc nào, làm gì) trong bảng sự kiện. Cấp lượt mới có thể không ghi lý do.
- Giáo viên không sửa được đáp án của em, cũng không sửa đề trong giờ thi: chỉ gia hạn, buộc nộp, mở lại, mở lượt mới.
- Buộc nộp dùng CÙNG hàm chốt với nộp tay và quét tự động.
- Số liệu rời màn hình, thoát toàn màn hình, offline do trình duyệt báo: chỉ để cân nhắc, không tự trừ điểm.
- Giáo viên chỉ xem và thao tác trên kỳ thi do chính mình tạo. Kỳ thi hoặc lượt thi không thuộc giáo viên
  được báo như không tồn tại (ExamNotFound), để không lộ việc nó có trong hệ thống.
"""

from __future__ import annotations

import secrets
import time
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError, OperationalError

from app.modules.exams.attempts.service import AttemptService, SubmitResult
from app.modules.exams.domain.deadline import duration_fits
from app.modules.exams.domain.exceptions import (
    AttemptClosed,
    ExamExtensionBusy,
    ExamNotFound,
    InvalidTeacherAction,
)
from app.modules.exams.domain.receipt import content_digest
from app.modules.notifications.student import exam_notice, results_released

from ..monitor.repository import MonitorRepository
from ..monitor.schemas import AddExamStudentResult
from ..monitor.service import require_started_room

MAX_EXTENSION_MINUTES = 240


class _AttemptsBusy(Exception):
    """Some attempts stayed locked while extending the room; the transaction is retried."""


class TeacherControlService:
    """Thao tác của giáo viên lên lượt thi.

    Dùng AttemptService cho phần vòng đời dùng chung (khóa dòng lượt thi, chốt bài, ghi sự kiện) và
    MonitorRepository cho các câu lệnh chỉ giáo viên được chạy (gia hạn, mở lại, mở lượt mới, kiểm quyền sở hữu).
    """

    def __init__(
        self,
        attempts: AttemptService,
        monitor: MonitorRepository | None = None,
        now_fn: Callable[[], datetime] | None = None,
    ) -> None:
        self.attempts = attempts
        self.db = attempts.db
        self.monitor = monitor or MonitorRepository(attempts.db)
        self.now_fn = now_fn or attempts.now_fn

    def add_student(
        self, exam_id: int, teacher_id: int, student_id: int, minutes_after_close: int | None = None,
    ) -> AddExamStudentResult:
        with self.db.begin():
            # Khóa kỳ thi trước khi đọc danh sách để tuần tự hóa với hủy, gia hạn và thêm lại.
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            if exam.kind != "exam":
                raise InvalidTeacherAction("Chỉ bổ sung người dự thi cho bài thi tập trung.")
            student = self.monitor.lock_active_student(student_id)
            if student is None:
                raise InvalidTeacherAction("Tài khoản học sinh không còn khả dụng.")
            added = not self.monitor.is_participant(exam_id, student_id)
            if added:
                now = self.now_fn()
                require_started_room(exam, now)
                closed = now >= exam.closes_at
                if closed and minutes_after_close is None:
                    raise InvalidTeacherAction("Phòng đã đóng. Chọn số phút làm bài riêng cho học sinh.")
                if not closed and minutes_after_close is not None:
                    raise InvalidTeacherAction("Phòng đang mở. Kiểm tra lại hạn nộp trước khi bổ sung.")
                # Mở lượt làm lại không xóa khả năng học sinh đã xem đáp án từ lượt cũ.
                if not closed and exam.show_correct_answers and self.attempts.repo.all_participants_submitted(exam_id):
                    raise InvalidTeacherAction("Toàn bộ học sinh đã nộp và có thể đã xem đáp án. Không thể bổ sung học sinh.")
                self.monitor.add_student(exam_id, student_id)
                exam_notice(self.db, exam, "Em vừa được thêm vào phòng thi", ids=[student_id], key="assigned")
                if closed:
                    minutes = self._need_minutes(minutes_after_close)
                    attempt_id = self.monitor.insert_extra_attempt(
                        exam_id=exam_id, student_id=student_id, attempt_no=1, now=now,
                        deadline_at=now + timedelta(minutes=minutes), granted_by=teacher_id,
                        reason=None, shuffle_seed=secrets.randbits(62),
                    )
                    self._log(attempt_id, "teacher_grant", teacher_id, None, minutes=minutes)
            return AddExamStudentResult(student_id=student_id, full_name=student.full_name, added=added)

    def update_info(self, exam_id: int, *, teacher_id: int, version: int, title: str,
                    description: str | None) -> None:
        """Lát 3.1: sửa tên và mô tả. Kỳ đã hủy giữ nguyên để lưu vết."""
        title = " ".join(title.split())
        description = (description or "").strip() or None
        with self.db.begin():
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            if exam.status != "published":
                raise InvalidTeacherAction("Chỉ sửa thông tin kỳ thi đã phát hành và chưa hủy.")
            if (exam.title, exam.description) == (title, description):
                return  # Gửi lại đúng yêu cầu vừa lưu.
            if exam.version != version:
                raise InvalidTeacherAction("Kỳ thi đã thay đổi. Hãy tải lại trước khi sửa.")
            exam.title, exam.description = title, description
            exam.version += 1

    def change_homework_deadline(self, exam_id: int, *, teacher_id: int, version: int,
                                 previous_close: datetime, closes_at: datetime) -> int:
        """Lát 3.3: đổi hạn chung của bài tập hạn cố định. Trả số lượt đang làm có hạn mới.

        Bài đã nộp giữ nguyên điểm và biên nhận. Lượt đang làm: kéo dài thì lượt đang bị giới hạn bởi hạn cũ được
        tính lại theo thời lượng, rút ngắn thì lượt nào quá hạn mới được cắt về hạn mới. Gia hạn riêng vẫn giữ.
        """
        with self.db.begin():
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            if exam.kind != "homework" or exam.homework_mode != "fixed" or exam.status != "published":
                raise InvalidTeacherAction("Chỉ đổi hạn chung của bài tập hạn cố định đã phát hành và chưa hủy.")
            if exam.closes_at == closes_at:
                return 0  # Gửi lại đúng yêu cầu vừa lưu.
            if exam.version != version or exam.closes_at != previous_close:
                raise InvalidTeacherAction("Hạn nộp đã thay đổi. Hãy tải lại trước khi sửa.")
            now = self.now_fn()
            if closes_at <= now or (exam.opens_at and closes_at <= exam.opens_at):
                raise InvalidTeacherAction("Hạn nộp mới phải ở tương lai.")
            old_close = exam.closes_at
            changed = 0
            for attempt in self.attempts.repo.lock_exam_attempts(exam_id):
                if attempt.status != "in_progress":
                    continue
                if closes_at > old_close and attempt.deadline_at == old_close:
                    deadline = min(closes_at, attempt.started_at + timedelta(minutes=exam.duration_minutes))
                elif closes_at < old_close and attempt.deadline_at > closes_at:
                    deadline = closes_at
                else:
                    continue
                if deadline != attempt.deadline_at:
                    attempt.deadline_at = deadline
                    changed += 1
            exam.closes_at = closes_at
            exam.version += 1
            exam_notice(self.db, exam, "Đổi hạn nộp bài tập", detail=f" · Hạn mới {closes_at:%H:%M %d/%m}.")
            return changed

    def remove_student(self, exam_id: int, *, teacher_id: int, student_id: int) -> None:
        """Lát 3.2: gỡ học sinh giao nhầm khi em chưa bắt đầu lượt nào.

        Khóa kỳ thi như đổi lịch: lượt đầu của em cũng khóa chia sẻ kỳ thi nên hai việc không xen nhau.
        """
        with self.db.begin():
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            if exam.status != "published" or exam.kind not in ("exam", "homework"):
                raise InvalidTeacherAction("Chỉ gỡ học sinh khỏi kỳ thi hoặc bài tập đã phát hành và chưa hủy.")
            if not self.monitor.is_participant(exam_id, student_id):
                return  # Đã gỡ trước đó.
            if self.monitor.student_has_attempt(exam_id, student_id):
                raise InvalidTeacherAction("Em đã bắt đầu làm bài nên không gỡ được. Bài làm của em được giữ nguyên.")
            self.monitor.remove_participant(exam_id, student_id)
            exam_notice(self.db, exam, "Em không còn trong danh sách bài này", ids=[student_id])

    # ----- quy tắc chung -----
    @staticmethod
    def _need_reason(reason: str) -> str:
        reason = (reason or "").strip()
        if not reason:
            raise InvalidTeacherAction("Phải ghi lý do cho thao tác này.")
        return reason

    @staticmethod
    def _need_minutes(minutes: int) -> int:
        if not isinstance(minutes, int) or isinstance(minutes, bool) or not 1 <= minutes <= MAX_EXTENSION_MINUTES:
            raise InvalidTeacherAction(f"Số phút phải từ 1 đến {MAX_EXTENSION_MINUTES}.")
        return minutes

    def _require_owned_attempt(self, attempt_id: int, teacher_id: int, exam_id: int | None = None) -> None:
        # Người tạo kỳ thi không đổi, nên kiểm bằng câu đọc thường trước khi khóa dòng lượt thi là đủ.
        if not self.monitor.owns_attempt(attempt_id, teacher_id, exam_id):
            self.db.rollback()
            raise ExamNotFound("Không tìm thấy lượt thi.")

    def _log(self, attempt_id: int, kind: str, teacher_id: int, reason: str | None, **extra: Any) -> None:
        payload = {"teacher_id": teacher_id, **extra}
        if reason is not None:
            payload["reason"] = reason
        self.attempts.repo.add_event(
            attempt_id=attempt_id, type=kind, now=self.now_fn(),
            payload=payload,
        )

    # ----- gia hạn -----
    def extend_attempt(
        self, attempt_id: int, *, minutes: int, teacher_id: int, reason: str, exam_id: int | None = None
    ) -> datetime:
        """Gia hạn một em. Trả hạn nộp mới."""
        reason, minutes = self._need_reason(reason), self._need_minutes(minutes)
        self._require_owned_attempt(attempt_id, teacher_id, exam_id)
        attempt = self.attempts.repo.lock_attempt(attempt_id)
        if attempt is None:
            self.db.rollback()
            raise ExamNotFound("Không tìm thấy lượt thi.")
        exam = self.monitor.lock_published_for_read(attempt.exam_id, teacher_id)
        if exam is None:
            self.db.rollback()
            raise InvalidTeacherAction("Kỳ thi không còn mở.")
        if attempt.status != "in_progress":
            self.db.rollback()
            raise InvalidTeacherAction('Lượt thi đã nộp; dùng "mở lại" hoặc "mở lượt mới".')
        if attempt.deadline_at <= self.now_fn():
            self.db.rollback()
            raise InvalidTeacherAction("Lượt thi đã hết giờ. Chờ chốt bài rồi mở lại nếu cần.")
        old_deadline = attempt.deadline_at
        new_deadline = old_deadline + timedelta(minutes=minutes)
        try:
            self.monitor.extend_attempt_deadline(attempt_id, new_deadline)
            exam_notice(self.db, exam, "Được gia hạn làm bài",
                        ids=[attempt.student_id], detail=f" · Hạn mới {new_deadline:%H:%M ngày %d/%m}.")
            self._log(
                attempt_id, "teacher_extend", teacher_id, reason, minutes=minutes,
                old_deadline=old_deadline.isoformat(), new_deadline=new_deadline.isoformat(),
            )
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return new_deadline

    def reschedule(self, exam_id: int, *, teacher_id: int, version: int, previous_close: datetime,
                   opens_at: datetime, closes_at: datetime, duration_minutes: int) -> None:
        with self.db.begin():
            # First read locks the exam before taking a snapshot of its attempts.
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            now = self.now_fn()
            if exam.kind != "exam":
                raise InvalidTeacherAction("Loại bài này không dùng khung giờ thi chung.")
            if exam.status != "published" or not exam.closes_at or exam.closes_at <= now:
                raise InvalidTeacherAction("Chỉ đổi lịch kỳ thi đã phát hành và chưa kết thúc.")
            if exam.version != version or exam.closes_at != previous_close:
                raise InvalidTeacherAction("Lịch thi đã thay đổi. Hãy tải lại trước khi sửa.")
            if self.monitor.has_attempt(exam_id):
                raise InvalidTeacherAction("Đã có học sinh bắt đầu làm bài. Không thể đổi lịch.")
            if opens_at != exam.opens_at and opens_at < now.replace(second=0, microsecond=0):
                raise InvalidTeacherAction("Giờ mở mới không được ở quá khứ.")
            if closes_at <= now or not duration_fits(opens_at, closes_at, duration_minutes):
                raise InvalidTeacherAction("Giờ đóng phải ở tương lai và đủ thời gian làm bài.")
            if (exam.opens_at, exam.closes_at, exam.duration_minutes) != (opens_at, closes_at, duration_minutes):
                exam_notice(self.db, exam, "Thay đổi lịch thi",
                            detail=f" · Từ {opens_at:%H:%M %d/%m} đến {closes_at:%H:%M %d/%m}, {duration_minutes} phút.")
            exam.opens_at, exam.closes_at = opens_at, closes_at
            exam.duration_minutes = duration_minutes
            exam.schedule_inputs = None
            exam.version += 1

    def extend_exam(self, exam_id: int, *, minutes: int, teacher_id: int, reason: str) -> int:
        """Gia hạn cả phòng: dời giờ đóng phòng và hạn của mọi em đang làm. Trả số lượt đã gia hạn."""
        reason, minutes = self._need_reason(reason), self._need_minutes(minutes)
        for delay in (0, 0.025, 0.075):
            if delay:
                time.sleep(delay)  # The failed transaction has already released its connection.
            try:
                return self._extend_room_once(exam_id, minutes, teacher_id, reason)
            except _AttemptsBusy:
                continue  # Rolled back: a force-submit waiting for the exam can finish before the next try.
            except OperationalError as exc:
                code = exc.orig.args[0] if exc.orig.args else None
                if self.db.get_bind().dialect.name != "mysql" or code not in (1205, 1213, 3572):
                    raise
                if code == 1205:  # The server has already waited for a lock.
                    break
        raise ExamExtensionBusy("Phòng thi đang được cập nhật. Chưa gia hạn, vui lòng thử lại.")

    def _extend_room_once(self, exam_id: int, minutes: int, teacher_id: int, reason: str) -> int:
        with self.db.begin():
            # Match first entry: lock the exam before touching the attempt index.
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            if exam.kind != "exam":
                raise InvalidTeacherAction("Chỉ gia hạn cả phòng cho bài thi tập trung.")
            now = self.now_fn()
            if exam.status != "published" or not exam.opens_at <= now < exam.closes_at:
                raise InvalidTeacherAction("Chỉ gia hạn cả phòng khi kỳ thi đang mở.")
            # Force-submit and reopen may hold an attempt while waiting for the exam, so attempts are
            # never waited on here. Rows still busy after a short pause release the whole transaction.
            ids = self.monitor.lock_extendable_attempt_ids(exam_id, now)
            if ids is None:
                raise _AttemptsBusy
            if self.monitor.extend_exam_close(exam_id, teacher_id, minutes) != 1:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            self.monitor.extend_attempts(exam_id, ids, minutes)
            exam_notice(self.db, exam, "Gia hạn phòng thi", detail=f" · Thêm {minutes} phút.")
            for attempt_id in ids:
                self._log(attempt_id, "teacher_extend_exam", teacher_id, reason, minutes=minutes)
            return len(ids)

    # ----- buộc nộp, mở lại, mở lượt mới -----
    def _lock_published_exam(self, exam_id: int, teacher_id: int) -> None:
        # Cùng thứ tự với cấp lượt mới: khóa lượt trước, rồi đọc trạng thái kỳ thi mới nhất.
        exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
        if exam is None or exam.status != "published":
            self.db.rollback()
            raise InvalidTeacherAction("Kỳ thi không còn mở.")

    def force_submit_group(self, exam_id: int, teacher_id: int, reasons: dict[int, str]):
        """Return a separate outcome for each requested attempt, including races with manual submit."""
        try:
            if self.monitor.get_owned_exam(exam_id, teacher_id) is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            rows = self.attempts.repo.lock_room_attempts(exam_id, sorted(reasons))
            if not self.monitor.lock_published_for_read(exam_id, teacher_id):
                raise InvalidTeacherAction("Kỳ thi không còn mở.")
            outcomes: dict[int, SubmitResult | ExamNotFound | AttemptClosed] = {}
            active = []
            for row in rows:
                if row.status == "in_progress":
                    self._need_reason(reasons[row.id])
                    active.append(row)
                else:
                    outcomes[row.id] = AttemptClosed("Lượt thi đã được nộp.", receipt_code=row.receipt_code)
            if active:
                results = self.attempts.finalize_saved_batch(active, teacher_id, reasons)
                outcomes.update({r.attempt_id: r for r in results})
            for aid in reasons.keys() - outcomes.keys():
                outcomes[aid] = ExamNotFound("Không tìm thấy lượt thi.")
            self.db.commit()
            return outcomes
        except Exception:
            self.db.rollback()
            raise

    def force_submit(
        self, attempt_id: int, *, teacher_id: int, reason: str, exam_id: int | None = None
    ) -> SubmitResult:
        reason = self._need_reason(reason)
        self._require_owned_attempt(attempt_id, teacher_id, exam_id)
        attempt = self.attempts.repo.lock_attempt(attempt_id)
        if attempt is None:
            self.db.rollback()
            raise ExamNotFound("Không tìm thấy lượt thi.")
        if not self.monitor.lock_published_for_read(attempt.exam_id, teacher_id):
            self.db.rollback()
            raise InvalidTeacherAction("Kỳ thi không còn mở.")
        return self.attempts.force_submit(
            attempt_id,
            reason="teacher_force",
            audit=lambda result: self._log(
                attempt_id, "teacher_force_submit", teacher_id, reason, receipt=result.receipt_code
            ),
        )

    def reopen_attempt(
        self, attempt_id: int, *, minutes: int, teacher_id: int, reason: str, exam_id: int | None = None
    ) -> datetime:
        """Mở lại lượt đã bị hệ thống tự chốt để em làm tiếp với đáp án đã lưu.

        Không mở lại bài em đã tự nộp: em đã chủ động kết thúc, cô dùng "mở lượt mới" nếu muốn cho làm lại.
        """
        reason, minutes = self._need_reason(reason), self._need_minutes(minutes)
        self._require_owned_attempt(attempt_id, teacher_id, exam_id)
        target = self.attempts.repo.get_attempt(attempt_id)
        if target is None:
            self.db.rollback()
            raise ExamNotFound("Không tìm thấy lượt thi.")
        attempts = self.monitor.lock_student_attempts(target.exam_id, target.student_id)
        if not attempts or attempts[-1].id != attempt_id:
            self.db.rollback()
            raise InvalidTeacherAction("Học sinh đã có lượt mới. Hãy tải lại danh sách.")
        attempt = attempts[-1]
        self._lock_published_exam(attempt.exam_id, teacher_id)
        now = self.now_fn()
        if attempt.status == "submitted":
            self.db.rollback()
            raise InvalidTeacherAction('Em đã tự nộp bài; dùng "mở lượt mới" nếu muốn cho làm lại.')
        if attempt.status != "auto_submitted":
            self.db.rollback()
            raise InvalidTeacherAction("Lượt thi đang làm, không cần mở lại.")
        previous_receipt = attempt.receipt_code
        new_deadline = now + timedelta(minutes=minutes)
        try:
            if self.monitor.reopen_attempt(attempt_id, new_deadline) != 1:
                raise InvalidTeacherAction("Không mở lại được lượt thi.")
            retired = self.attempts.repo.retire_pending_copies(attempt_id, "superseded_by_reopen")
            self._log(
                attempt_id, "teacher_reopen", teacher_id, reason, minutes=minutes, retired_copies=retired,
                previous_receipt=previous_receipt, new_deadline=new_deadline.isoformat(),
            )
            exam_notice(self.db, self.monitor.get_owned_exam(attempt.exam_id, teacher_id), "Lượt thi đã mở lại",
                        ids=[attempt.student_id], detail=f" · Hạn mới {new_deadline:%H:%M ngày %d/%m}.")
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise
        return new_deadline

    def decide_late_submission(
        self, exam_id: int, late_id: int, *, accept: bool, teacher_id: int, reason: str,
        official_digest: str | None = None,
    ) -> SubmitResult | None:
        """Cô quyết định bản nộp muộn. Chấp nhận thì bản đó thành bài chính thức và được chấm lại (giữ mã biên nhận,
        thêm dòng lịch sử chấm). Từ chối thì bài chính thức giữ nguyên.

        Thứ tự khóa giống đường nộp bài của em (khóa lượt thi trước, rồi mới tới dòng bài nộp muộn) để hai việc
        chạy cùng lúc không khóa chéo nhau.
        """
        reason = self._need_reason(reason)
        if self.monitor.get_owned_exam(exam_id, teacher_id) is None:
            self.db.rollback()
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        attempt_id = self.monitor.get_late_attempt_id(late_id, exam_id)
        if attempt_id is None:
            self.db.rollback()
            raise ExamNotFound("Không tìm thấy bài nộp muộn.")
        try:
            attempt = self.attempts.repo.lock_attempt(attempt_id)
            late = self.monitor.lock_late_submission(late_id, exam_id)
            if attempt is None or late is None:
                raise ExamNotFound("Không tìm thấy bài nộp muộn.")
            self._lock_published_exam(exam_id, teacher_id)
            if official_digest is not None and content_digest(attempt.answers) != official_digest:
                raise InvalidTeacherAction("Bài chính thức đã thay đổi. Hãy kiểm tra lại trước khi duyệt.")
            if late.decision != "pending":
                raise InvalidTeacherAction("Bài nộp muộn này đã được quyết định.")
            if attempt.status != "auto_submitted":
                raise InvalidTeacherAction("Lượt thi đã thay đổi. Hãy tải lại danh sách bài nộp muộn.")
            result = None
            if accept:
                key_row = self.attempts.answer_key_for(attempt.exam_id)
                if key_row is None:
                    raise InvalidTeacherAction("Kỳ thi thiếu khóa đáp án, chưa chấm lại được.")
                graded = self.attempts.grade_and_record(
                    attempt_id=attempt.id, key_row=key_row, answers=late.answers, now=self.now_fn(),
                    reason="late_accepted",
                )
                digest = content_digest(late.answers)
                self.attempts.repo.replace_final_answers(
                    attempt_id=attempt.id, answers=late.answers, digest=digest,
                    score=graded.score, max_score=graded.max_score,
                )
                result = SubmitResult(
                    attempt_id=attempt.id, status=attempt.status, receipt_code=attempt.receipt_code,
                    submitted_at=attempt.submitted_at, content_digest=digest, score=graded.score,
                    max_score=graded.max_score, late=True,
                )
            late.decision = "accepted" if accept else "rejected"
            late.decided_by = teacher_id
            exam_notice(self.db, self.monitor.get_owned_exam(exam_id, teacher_id),
                        "Đã chấp nhận bài nộp muộn" if accept else "Bài nộp muộn không được chấp nhận",
                        ids=[attempt.student_id], key=f"late:{late_id}", results=True)
            self._log(attempt.id, "teacher_late_decision", teacher_id, reason, late_id=late_id, accepted=accept)
            self.db.commit()
            return result
        except Exception:
            self.db.rollback()
            raise

    def cancel_exam(self, exam_id: int, *, teacher_id: int, reason: str) -> None:
        """Hủy kỳ thi đã phát hành: không nhận bài lưu hay nộp thêm. Bài đã nộp và biên nhận vẫn giữ để đối soát."""
        self._need_reason(reason)
        try:
            if self.monitor.cancel_exam(exam_id, teacher_id) != 1:
                exam = self.monitor.get_owned_exam(exam_id, teacher_id)
                if exam is None:
                    raise ExamNotFound("Không tìm thấy kỳ thi.")
                raise InvalidTeacherAction("Chỉ hủy được kỳ thi đang phát hành.")
            exam = self.monitor.get_owned_exam(exam_id, teacher_id)
            title = {"exam": "Kỳ thi đã hủy", "practice": "Đã thu hồi đề luyện tập", "homework": "Đã hủy bài tập"}
            exam_notice(self.db, exam, title[exam.kind], key="cancelled")
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def set_results_visible_at(self, exam_id: int, *, teacher_id: int, at: datetime | None) -> None:
        """Legacy API: publish now, schedule publication, or hide results."""
        if at is not None:
            if at > self.now_fn():
                self.schedule_results(exam_id, teacher_id=teacher_id, at=at)
            else:
                self.release_results(exam_id, teacher_id=teacher_id)
            return
        with self.db.begin():
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None or exam.status not in ("published", "cancelled"):
                raise ExamNotFound("Không tìm thấy kỳ thi đã phát hành.")
            if exam.results_visible_at is not None or exam.results_scheduled_at is not None:
                exam.results_visible_at = exam.results_scheduled_at = None
                exam.version += 1

    def schedule_results(self, exam_id: int, *, teacher_id: int, at: datetime | None) -> None:
        try:
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None or exam.status != "published":
                raise ExamNotFound("Không tìm thấy kỳ thi đã phát hành.")
            now = self.now_fn()
            if exam.results_visible_at is not None and exam.results_visible_at <= now:
                raise InvalidTeacherAction("Kết quả kỳ thi đã công bố.")
            if at is not None and (at <= now or at < exam.closes_at):
                raise InvalidTeacherAction("Chọn giờ công bố trong tương lai và từ giờ đóng phòng trở đi.")
            if exam.results_scheduled_at != at:
                exam.results_scheduled_at = at
                exam.version += 1
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def release_results(self, exam_id: int, *, teacher_id: int) -> None:
        try:
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None or exam.status != "published":
                raise ExamNotFound("Không tìm thấy kỳ thi đã phát hành.")
            now = self.now_fn()
            # Entry and reopening need the exam lock. Check even expired attempts
            # still awaiting finalization without waiting on the opposite lock order.
            if exam.closes_at > now or self.monitor.has_in_progress_attempt(exam_id):
                raise InvalidTeacherAction("Chờ kỳ thi đóng và mọi lượt làm bài được chốt trước khi công bố.")
            if exam.results_visible_at is None or exam.results_visible_at > now:
                # MySQL DATETIME rounds fractions to a whole second. The change
                # published after commit must already be visible to readers.
                exam.results_visible_at = now.replace(microsecond=0)
                results_released(self.db, exam)
                exam.results_scheduled_at = None
                exam.version += 1
            self.db.commit()
        except Exception:
            self.db.rollback()
            raise

    def open_extra_attempt(
        self, exam_id: int, student_id: int, *, teacher_id: int, reason: str | None = None, minutes: int | None = None,
        previous_attempt_id: int | None = None,
    ) -> int:
        """Mở lượt mới (làm lại từ đầu) cho một em. Lượt có attempt_no lớn nhất là lượt tính điểm.

        Chỉ khi lượt hiện hành đã kết thúc. Hai lần bấm cùng lúc chỉ ra một lượt nhờ UNIQUE(exam, student, attempt_no).
        """
        if reason is not None:
            reason = self._need_reason(reason)
        if minutes is not None:
            minutes = self._need_minutes(minutes)
        try:
            exam = self.monitor.get_owned_exam(exam_id, teacher_id)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            if exam.status != "published":
                raise InvalidTeacherAction("Kỳ thi chưa phát hành.")
            if exam.kind != "exam":
                raise InvalidTeacherAction("Chỉ cấp lượt thi mới cho bài thi tập trung.")
            if not self.monitor.is_participant(exam_id, student_id):
                raise InvalidTeacherAction("Học sinh không có tên trong kỳ thi.")
            attempts = self.monitor.lock_student_attempts(exam_id, student_id)
            # Đọc có khóa để thấy trạng thái mới nhất, kể cả khi lượt bị giữ trong lúc cô hủy.
            exam = self.monitor.get_owned_exam(exam_id, teacher_id, for_update=True)
            if exam is None or exam.status != "published":
                raise InvalidTeacherAction("Kỳ thi không còn mở để cấp lượt mới.")
            now = self.now_fn()
            if not attempts and now >= exam.closes_at:
                raise InvalidTeacherAction("Em chưa vào thi và phòng đã đóng.")
            if not attempts:
                raise InvalidTeacherAction("Em chưa vào thi; em tự bắt đầu được, không cần mở lượt mới.")
            if previous_attempt_id is not None and attempts[-1].id != previous_attempt_id:
                raise InvalidTeacherAction("Lượt hiện tại đã thay đổi. Tải lại danh sách trước khi cấp lượt mới.")
            if attempts[-1].status == "in_progress":
                raise InvalidTeacherAction("Lượt hiện tại còn đang làm; dùng gia hạn hoặc buộc nộp.")
            new_id = self.monitor.insert_extra_attempt(
                exam_id=exam_id, student_id=student_id, attempt_no=attempts[-1].attempt_no + 1, now=now,
                deadline_at=now + timedelta(minutes=minutes or exam.duration_minutes), granted_by=teacher_id,
                reason=reason, shuffle_seed=secrets.randbits(62),
            )
            self._log(new_id, "teacher_grant", teacher_id, reason, previous_attempt_id=attempts[-1].id)
            exam_notice(self.db, exam, "Em có lượt thi mới", ids=[student_id], key=f"extra:{new_id}")
            self.db.commit()
            return new_id
        except IntegrityError as exc:
            self.db.rollback()
            raise InvalidTeacherAction("Lượt mới vừa được mở bởi một thao tác khác.") from exc
        except Exception:
            self.db.rollback()
            raise
