"""Theo dõi và điều khiển phòng thi của giáo viên.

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
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.exc import IntegrityError, OperationalError

from app.core.clock import center_local_now
from app.models.exam import Exam
from app.modules.exams.attempts.service import AttemptService, SubmitResult
from app.modules.exams.domain.deadline import duration_fits
from app.modules.exams.domain.errors import (
    AttemptClosed,
    ExamExtensionBusy,
    ExamNotFound,
    InvalidTeacherAction,
)
from app.modules.exams.domain.grading import short_matches
from app.modules.exams.domain.integrity import FLAGGED, OK, assess
from app.modules.exams.domain.monitor import answered_count, classify
from app.modules.exams.domain.paper_view import build_exam_paper
from app.modules.exams.domain.receipt import content_digest
from app.modules.notifications.student import exam_notice, results_released

from .repository import MonitorRepository
from .schemas import (
    AddableStudent,
    AddExamStudentResult,
    ExamMonitorInfo,
    ExamResultExportRow,
    ExamResultReview,
    ExamResultRow,
    ExamState,
    LateSubmissionItem,
    TeacherExamItem,
)

MAX_EXTENSION_MINUTES = 240


def _exam_state(status: str, opens_at: datetime, closes_at: datetime, now: datetime) -> ExamState:
    if status == "cancelled":
        return "cancelled"
    if now < opens_at:
        return "upcoming"
    return "open" if now < closes_at else "ended"


def _require_started_room(exam: Exam, now: datetime) -> None:
    if (
        exam.status != "published" or exam.opens_at is None or exam.closes_at is None
        or now < exam.opens_at
    ):
        raise InvalidTeacherAction("Chỉ bổ sung học sinh cho kỳ thi đã mở và chưa bị hủy.")


class _AttemptsBusy(Exception):
    """Some attempts stayed locked while extending the room; the transaction is retried."""


@dataclass
class StudentStatus:
    student_id: int
    full_name: str
    state: str
    attempt_id: int | None
    attempt_no: int | None
    answered: int
    current_item: str | None
    started_at: datetime | None
    deadline_at: datetime | None
    last_seen_at: datetime | None
    seconds_since_seen: int | None
    submitted_at: datetime | None
    score: Any
    max_score: Any
    away_count: int
    away_ms: int
    fullscreen_exit_count: int
    offline_count: int
    extra_attempt_reason: str | None
    homework_due_at: datetime | None = None
    class_id: int | None = None
    class_name: str | None = None
    receipt_code: str | None = None
    content_digest: str | None = None
    # "ok" / "warning" / "flagged" kèm lý do tiếng Việt (domain/integrity.py). Chỉ để cô xem lại, không tự trừ điểm.
    integrity: str = OK
    integrity_reasons: list[str] = field(default_factory=list)


@dataclass
class ExamOverview:
    students: list[StudentStatus]
    totals: dict[str, int]
    exam: ExamMonitorInfo | None = None


class MonitorService:
    def __init__(self, repo: MonitorRepository, now_fn: Callable[[], datetime] = center_local_now) -> None:
        self.repo = repo
        self.now_fn = now_fn

    def event_log(self, exam_id, teacher_id, attempt_id, before):
        from app.modules.exams.domain.monitor import ALLOWED_EVENT_TYPES

        with self.repo.db.begin():
            if not self.repo.owns_attempt(attempt_id, teacher_id, exam_id):
                raise ExamNotFound("Không tìm thấy lượt thi.")
            rows = self.repo.attempt_events(attempt_id, ALLOWED_EVENT_TYPES, before)
            return {"items": [dict(row._mapping) for row in rows[:50]],
                    "before": rows[49].id if len(rows) > 50 else None}

    def find_addable_students(self, exam_id: int, teacher_id: int, query: str) -> list[AddableStudent]:
        with self.repo.db.begin():
            exam = self.repo.get_owned_exam(exam_id, teacher_id)
            if exam is None:
                raise ExamNotFound("Không tìm thấy kỳ thi.")
            _require_started_room(exam, self.now_fn())
            query = query.strip()
            if len(query) < 2:
                return []
            return [
                AddableStudent(student_id=row.student_id, full_name=row.full_name, grade=row.grade,
                               phone_last_four=row.phone_number[-4:])
                for row in self.repo.find_addable_students(exam_id, query)
            ]

    def overview(self, exam_id: int, teacher_id: int) -> ExamOverview:
        exam = self.repo.monitored_exam(exam_id, teacher_id)
        if exam is None:
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        now = self.now_fn()
        info = None
        if exam.status != "draft":
            class_ids = self.repo.monitored_classes(exam, teacher_id)
            names = self.repo.list_class_names(set(class_ids))
            info = ExamMonitorInfo(
                read_only=exam.created_by != teacher_id or (
                    self.repo.assistant is not None and self.repo.get_owned_exam(exam_id, teacher_id) is None
                ),
                version=exam.version, kind=exam.kind,
                homework_week=exam.homework_week, homework_mode=exam.homework_mode,
                title=exam.title, state=_exam_state(exam.status, exam.opens_at, exam.closes_at, now),
                opens_at=exam.opens_at, closes_at=exam.closes_at, duration_minutes=exam.duration_minutes,
                class_names=[names.get(key, f"Lớp #{key}") for key in class_ids],
                description=exam.description, show_correct_answers=exam.show_correct_answers, paper_id=exam.paper_id,
                results_visible_at=exam.results_visible_at,
                results_scheduled_at=exam.results_scheduled_at,
            )
        students: list[StudentStatus] = []
        for row in self.repo.list_participants_with_latest_attempt(exam_id, scoped=self.repo.assistant is not None):
            state = classify(status=row.status, last_seen_at=row.last_seen_at, now=now)
            seen = max(0, int((now - row.last_seen_at).total_seconds())) if row.last_seen_at else None
            counters = {
                "away_count": row.away_count or 0, "away_ms": row.away_ms or 0,
                "fullscreen_exit_count": row.fullscreen_exit_count or 0, "offline_count": row.offline_count or 0,
            }
            integrity = assess(**counters)
            students.append(
                StudentStatus(
                    student_id=row.student_id, full_name=row.full_name, class_id=row.class_id, class_name=row.class_name,
                    state=state, attempt_id=row.attempt_id,
                    attempt_no=row.attempt_no, answered=answered_count(row.answers), current_item=row.current_item,
                    started_at=row.started_at, deadline_at=row.deadline_at, last_seen_at=row.last_seen_at,
                    homework_due_at=row.homework_due_at,
                    seconds_since_seen=seen, submitted_at=row.submitted_at, score=row.score, max_score=row.max_score,
                    **counters, extra_attempt_reason=row.grant_reason, receipt_code=row.receipt_code,
                    content_digest=row.content_digest, integrity=integrity.status,
                    integrity_reasons=integrity.reasons,
                )
            )
        totals = dict(Counter(s.state for s in students))
        totals["total"] = len(students)
        totals["flagged"] = sum(s.integrity == FLAGGED for s in students)
        self.repo.db.rollback()
        return ExamOverview(students=students, totals=totals, exam=info)

    def list_exams(self, teacher_id: int) -> list[TeacherExamItem]:
        rows = self.repo.list_exams(teacher_id)
        by_exam = {row.id: self.repo.monitored_classes(row, teacher_id) for row in rows}
        class_ids = {cid for ids in by_exam.values() for cid in ids}
        class_names = self.repo.list_class_names(class_ids)
        self.repo.db.rollback()
        now = self.now_fn()
        items = []
        for row in rows:
            items.append(TeacherExamItem(
                exam_id=row.id, title=row.title, kind=row.kind, status=row.status,
                homework_week=row.homework_week, homework_mode=row.homework_mode,
                state=_exam_state(row.status, row.opens_at, row.closes_at, now), opens_at=row.opens_at,
                closes_at=row.closes_at, duration_minutes=row.duration_minutes, results_visible_at=row.results_visible_at,
                participants=row.participants, started=row.started, finished=row.finished,
                submitted_students=row.submitted_students,
                class_ids=by_exam[row.id],
                class_names=[class_names.get(class_id, f"Lớp #{class_id}") for class_id in
                             by_exam[row.id]],
            ))
        return items

    def results(self, exam_id: int, teacher_id: int) -> list[ExamResultRow]:
        exam = self.repo.get_owned_exam(exam_id, teacher_id)
        if exam is None or exam.status == "draft":
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        rows = [ExamResultRow(**row._mapping) for row in self.repo.list_submitted_results(exam_id)]
        self.repo.db.rollback()
        return rows

    def result_export_rows(self, exam_id: int, teacher_id: int) -> list[ExamResultExportRow]:
        exam = self.repo.get_owned_exam(exam_id, teacher_id)
        if exam is None or exam.status == "draft":
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        rows = [ExamResultExportRow(**row._mapping) for row in self.repo.list_result_export_rows(exam_id)]
        self.repo.db.rollback()
        return rows

    def review_result(self, exam_id: int, attempt_id: int, teacher_id: int) -> ExamResultReview:
        row = self.repo.get_submitted_attempt(exam_id, attempt_id, teacher_id)
        if row is None:
            raise ExamNotFound("Không tìm thấy bài đã nộp.")
        attempt = row.ExamAttempt
        paper = build_exam_paper(row, attempt.shuffle_seed, attempt.shuffle_version)
        correct = {key: value["correct"] for key, value in (row.answer_key or {}).items()}
        answers = attempt.answers or {}
        result = ExamResultReview(
            attempt_no=attempt.attempt_no, full_name=row.full_name, submitted_at=attempt.submitted_at,
            score=attempt.score, max_score=attempt.max_score, paper=paper, source_file_id=row.source_file_id,
            answers=answers, correct_answers=correct, short_answer_matches={
                question["id"]: short_matches(answers[question["id"]], correct[question["id"]])
                for section in paper["sections"] for question in section["questions"]
                if question["type"] == "short_answer" and question["id"] in answers and question["id"] in correct
            },
        )
        self.repo.db.rollback()
        return result

    def late_submissions(self, exam_id: int, teacher_id: int) -> list[LateSubmissionItem]:
        if self.repo.get_owned_exam(exam_id, teacher_id) is None:
            raise ExamNotFound("Không tìm thấy kỳ thi.")
        rows = self.repo.list_late_submissions(exam_id)
        self.repo.db.rollback()
        return [
            LateSubmissionItem(
                late_id=row.id, attempt_id=row.attempt_id, student_id=row.student_id, received_at=row.received_at,
                reason=row.reason, decision=row.decision, receipt_code=row.receipt_code, attempt_no=row.attempt_no,
                in_progress=row.status == "in_progress", official_count=answered_count(row.official),
                late_count=answered_count(row.late), official_digest=content_digest(row.official),
                changed_count=sum(row.official.get(k) != row.late.get(k) for k in row.official.keys() | row.late.keys()),
            )
            for row in rows
        ]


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
                _require_started_room(exam, now)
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
