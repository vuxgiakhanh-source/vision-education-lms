"""Phòng thi phía học sinh: ghép lõi lượt thi (attempts) với đề và token lượt thi.

Không chứa quy tắc tranh chấp: bắt đầu, lưu, nộp, chuyển máy đều gọi AttemptService, nơi điều kiện nằm trong câu
lệnh SQL. Lớp này chỉ: chọn trường đề được phép cho học sinh xem, cấp và đổi token, ẩn điểm khi chưa tới giờ xem.
"""

from collections.abc import Callable
from datetime import datetime, timedelta
from math import ceil
from pathlib import Path

from app.core import clock
from app.core.clock import center_local_now
from app.modules.exams.attempts.service import AttemptService, AttemptView, Progress
from app.modules.exams.attempts.token import (
    AttemptClaims,
    issue_attempt_token,
    renewed_token,
    verify_attempt_token,
)
from app.modules.exams.domain.deadline import EARLY_ENTRY_MINUTES, in_lobby
from app.modules.exams.domain.exceptions import ExamNotFound, NotAllowedToEnter
from app.modules.exams.domain.grading import question_result, short_matches
from app.modules.exams.domain.paper_view import build_exam_paper
from app.modules.exams.source_files.docx_images import (
    docx_image_type,
    paper_image_references,
    read_docx_image,
)
from app.modules.exams.source_files.docx_preview import PREVIEW_NAME
from app.modules.exams.source_files.exceptions import (
    OfficeConversionFailed,
    OfficeConverterUnavailable,
    SourceFileNotFoundError,
    SourceFileReadError,
)
from app.modules.exams.source_files.libreoffice import derived_root, is_sha256
from app.modules.exams.source_files.repository import resolve_owned_file

from .lobby_pdf import MAX_BYTES, seal_pdf
from .repository import StudentRoomRepository
from .schemas import (
    AttemptControl,
    AttemptState,
    AttemptTiming,
    EventsRequest,
    LobbyState,
    ProgressIn,
    Receipt,
    SaveRequest,
    SaveResponse,
    StartResponse,
    StudentExamItem,
    StudentExamReview,
    StudentExamScore,
    StudentExamStatistics,
    StudentExamTopicBreakdown,
    StudentPaper,
    SubmitRequest,
)


class StudentRoomService:
    def __init__(
        self,
        repository: StudentRoomRepository,
        attempts: AttemptService,
        storage_root: Path,
        now_fn: Callable[[], datetime] = center_local_now,
    ) -> None:
        self.repository = repository
        self.attempts = attempts
        self.storage_root = storage_root
        self.now_fn = now_fn

    # ----- danh sách -----
    @staticmethod
    def lobby_state(row, now: datetime) -> LobbyState:
        if row.status == "cancelled":
            state = "cancelled"
        elif in_lobby(now, row.opens_at, row.early_entry):
            state = "lobby"
        elif now < row.opens_at:
            state = "upcoming"
        else:
            state = "open" if now < row.closes_at else "closed"
        return LobbyState(state=state, opens_at=row.opens_at, closes_at=row.closes_at,
                          duration_minutes=row.duration_minutes, server_now=now)

    def list_exams(self, student_ids: set[int]) -> dict[int, list[StudentExamItem]]:
        now = self.now_fn()
        items = {uid: [] for uid in student_ids}
        for row in self.repository.list_exams(student_ids):
            if row.attempt_status in ("submitted", "auto_submitted"):
                state = "submitted"
            elif row.attempt_status == "in_progress":
                state = "closed" if row.deadline_at is not None and now >= row.deadline_at else "in_progress"
            elif in_lobby(now, row.opens_at, row.early_entry):
                state = "lobby"
            elif now < row.opens_at:
                state = "upcoming"
            elif now < row.closes_at:
                state = "open"
            else:
                state = "closed"
            homework_due_at = None
            homework_status = None
            if row.kind == "homework":
                homework_due_at = max(row.closes_at, row.deadline_at or row.closes_at)
                if state == "submitted":
                    homework_status = "submitted"
                elif state == "closed" and row.attempt_status == "in_progress":
                    homework_status = "finalizing"
                elif now >= homework_due_at:
                    homework_status = "overdue"
                elif (homework_due_at - now).total_seconds() <= 24 * 3600:
                    homework_status = "due_soon"
                else:
                    homework_status = "pending"
            # A deadline crossing has no writer to emit SSE. Return the delay
            # from the same server clock used to decide this student's state.
            changes = []
            if state in ("upcoming", "lobby"):
                changes.append(row.opens_at)
                if state == "upcoming" and row.early_entry:
                    changes.append(row.opens_at - timedelta(minutes=EARLY_ENTRY_MINUTES))
            elif state == "open":
                changes.append(row.closes_at)
            elif state == "in_progress" and row.deadline_at is not None:
                changes.append(row.deadline_at)
            if homework_status == "pending":
                changes.append(homework_due_at - timedelta(hours=24))
            if homework_status in ("pending", "due_soon"):
                changes.append(homework_due_at)
            next_change = min((time for time in changes if time > now), default=None)
            items[row.student_id].append(StudentExamItem(
                next_change_ms=ceil((next_change - now).total_seconds() * 1000) if next_change else None,
                exam_id=row.id, title=row.title, kind=row.kind, opens_at=row.opens_at, closes_at=row.closes_at,
                homework_week=row.homework_week, homework_grade=row.homework_grade if row.homework_week else None,
                homework_due_at=homework_due_at, homework_status=homework_status,
                duration_minutes=row.duration_minutes, state=state, attempt_id=row.attempt_id,
                deadline_at=row.deadline_at, receipt_code=row.receipt_code,
                opens_in_seconds=max(0, ceil((row.opens_at - now).total_seconds())) if state == "lobby" else None,
            ))
        self.repository.db.rollback()
        return items

    def list_scores(self, student_ids: set[int]) -> dict[int, list[StudentExamScore]]:
        grouped = {uid: [] for uid in student_ids}
        for row in self.repository.listed_scores(student_ids):
            grouped[row.student_id].append(StudentExamScore.model_validate(row._mapping))
        return grouped

    def statistics(self, student_ids: set[int]) -> dict[int, StudentExamStatistics]:
        scores = self.list_scores(student_ids)
        topics = self.topic_breakdown(student_ids)
        return {uid: StudentExamStatistics(scores=scores[uid], topics=topics[uid]) for uid in student_ids}

    def topic_breakdown(self, student_ids: set[int]) -> dict[int, list[StudentExamTopicBreakdown]]:
        results = {uid: [] for uid in student_ids}
        for row in self.repository.topic_rows(student_ids, clock.center_local_now()):
            by_topic = {}
            for question_id, topic in (row.question_topics or {}).items():
                if question_id not in row.key:
                    continue
                counts = by_topic.setdefault(topic, [0, 0])
                counts[0] += question_result(row.key[question_id], row.answers.get(question_id)).status == "correct"
                counts[1] += 1
            results[row.student_id].extend(
                StudentExamTopicBreakdown(name=topic, correct=correct, total=total, submitted_at=row.submitted_at)
                for topic, (correct, total) in by_topic.items()
            )
        return results

    # ----- vào phòng -----
    def start_first_group(self, exam_id: int, devices: dict[int, str]) -> dict[int, StartResponse]:
        views = self.attempts.start_first_group(exam_id, devices)
        if not views:
            return {}
        row = self.repository.get_exam_paper(exam_id)
        self.repository.db.rollback()
        if row is None:
            raise NotAllowedToEnter("Kỳ thi chưa có đề.")
        shared = None
        if row.source_kind != "docx" or row.shuffle_questions is False:
            shared = StudentPaper.model_validate(build_exam_paper(row, None, 0))
        return {
            uid: StartResponse(**self._state_fields(view, uid),
                               paper=shared or build_exam_paper(row, view.shuffle_seed, view.shuffle_version))
            for uid, view in views.items()
        }

    def start(self, exam_id: int, student_id: int, device_id: str) -> StartResponse:
        view = self.attempts.start(exam_id, student_id, device_id)
        paper = self._paper(exam_id, view)
        return StartResponse(**self._state_fields(view, student_id), paper=paper)

    def take_over(self, claims: AttemptClaims, device_id: str) -> AttemptState:
        view = self.attempts.take_over(claims.attempt_id, claims.student_id, device_id)
        return AttemptState(**self._state_fields(view, claims.student_id))

    def review(
        self, exam_id: int, student_id: int, *, include_answers: bool, attempt_id: int | None = None,
    ) -> StudentExamReview:
        if include_answers:
            self.repository.lock_exam_for_answer_review(exam_id)
        attempt = self._require_review_attempt(exam_id, student_id, attempt_id)
        row = self.repository.get_exam_paper(exam_id)
        if row is None:
            raise ExamNotFound("Không tìm thấy đề thi.")
        correct = None
        if include_answers and row.show_correct_answers and self.attempts.repo.answers_can_be_released(
            exam_id, room_closed=self.now_fn() > row.closes_at,
        ):
            correct = self.repository.get_correct_answers(exam_id)
        paper = StudentPaper.model_validate(build_exam_paper(row, attempt.shuffle_seed, attempt.shuffle_version))
        short_answer_matches = None if correct is None else {
            question.id: short_matches(attempt.answers[question.id], correct[question.id])
            for section in paper.sections for question in section.questions
            if question.type == "short_answer" and question.id in attempt.answers and question.id in correct
        }
        result = StudentExamReview(
            paper=paper,
            pdf_size=row.source_size if row.source_kind == "pdf" else None,
            receipt_code=attempt.receipt_code, score=attempt.score, max_score=attempt.max_score,
            answers=attempt.answers, answers_enabled=row.show_correct_answers, correct_answers=correct, short_answer_matches=short_answer_matches,
        )
        self.repository.db.rollback()
        return result

    def review_source_claims(self, exam_id: int, student_id: int, attempt_id: int | None = None) -> AttemptClaims:
        attempt = self._require_review_attempt(exam_id, student_id, attempt_id)
        return AttemptClaims(attempt_id=attempt.id, student_id=student_id)

    # ----- làm bài -----
    @staticmethod
    def control(row) -> AttemptControl | None:
        if row.exam_status == "cancelled":
            return AttemptControl(action="cancelled")
        if row.status == "auto_submitted":
            return AttemptControl(action="force_submitted", receipt_code=row.receipt_code)
        return None

    def timing(self, claims: AttemptClaims) -> AttemptTiming:
        result = self.room_timing(claims)[1]
        if isinstance(result, AttemptControl):
            raise NotAllowedToEnter("Lượt thi không còn mở.")
        return result

    def room_timing(self, claims: AttemptClaims) -> tuple[int, AttemptTiming | AttemptControl]:
        row = self.repository.attempt_timing(claims.attempt_id, claims.student_id)
        self.repository.db.rollback()
        if row is None:
            raise NotAllowedToEnter("Lượt thi không còn mở.")
        return row.exam_id, self.control(row) or self._timing(claims, row.deadline_at, row.write_epoch)

    def _timing(self, claims: AttemptClaims, deadline: datetime, epoch: int | None = None) -> AttemptTiming:
        return AttemptTiming(
            deadline_at=deadline, server_now=self.now_fn(), attempt_token=renewed_token(claims, deadline),
            write_epoch=epoch,
        )

    def save(self, claims: AttemptClaims, request: SaveRequest) -> SaveResponse:
        progress = _progress(request.progress)
        version = self.attempts.sync(
            claims.attempt_id, claims.student_id, epoch=request.epoch, base_version=request.base_version,
            answers=request.answers, progress=progress, previous_answers=request.previous_answers,
        )
        deadline = self.attempts.current_deadline(claims.attempt_id, claims.student_id)
        return SaveResponse(answers_version=version, **self._timing(claims, deadline).model_dump())

    def submit(self, claims: AttemptClaims, request: SubmitRequest) -> Receipt:
        result = self.attempts.submit(
            claims.attempt_id, claims.student_id, epoch=request.epoch, answers=request.answers,
            request_id=request.request_id,
        )
        return self.receipt(result)

    @staticmethod
    def receipt(result) -> Receipt:
        return Receipt(
            attempt_id=result.attempt_id, status=result.status, receipt_code=result.receipt_code,
            submitted_at=result.submitted_at, content_digest=result.content_digest, late=result.late,
            score=result.score, max_score=result.max_score,
        )

    def record_events(self, request: EventsRequest) -> int:
        claims = verify_attempt_token(request.attempt_token)
        return self.attempts.record_events(claims.attempt_id, claims.student_id, request.events,
                                           request.integrity.model_dump() if request.integrity else None)

    def paper_file(self, claims: AttemptClaims) -> Path:
        """Tệp PDF gốc của đề, chỉ cho em đang có lượt trong kỳ thi đó."""
        paper, source = self._attempt_paper_and_source(claims)
        return self._pdf_path(paper, source)

    def lobby_pdf(self, exam_id, identities):
        rows = self.repository.lobby(exam_id, {uid for uid, _, _ in identities})
        now = self.now_fn()
        allowed = [identity for identity in identities
                   if (row := rows.get(identity[0])) and row.is_active and not row.must_change_password
                   and row.access_version == identity[1] and row.role == identity[2]
                   and row.status == "published" and in_lobby(now, row.opens_at, row.early_entry)]
        source = self.repository.lobby_source(exam_id) if allowed else None
        self.repository.db.rollback()
        if source is None or source.size_bytes > MAX_BYTES or not is_sha256(source.sha256):
            return {}
        path = resolve_owned_file(self.storage_root, source.owner_id, source.storage_path)
        if not path:
            return {}
        payload = seal_pdf(path, exam_id, source.sha256)
        return dict.fromkeys(allowed, payload) if payload else {}

    def pdf_files(self, pairs: set[tuple[int, int]], review_exam_id: int | None, *,
                  digest_only=False, release_exam_id: int | None = None):
        rows = self.repository.pdf_sources(pairs, review_exam_id, release_exam_id=release_exam_id)
        self.repository.db.rollback()
        now = self.now_fn() if release_exam_id is not None else None
        selected = {}
        for row in rows:
            # The sweeper may not yet have finalized a timed-out attempt.
            if now is not None and now >= row.deadline_at:
                continue
            if (row.student_id, row.attempt_id) in pairs:
                selected[row.student_id, row.attempt_id] = row
            if review_exam_id is not None and (row.student_id, 0) in pairs:
                selected.setdefault((row.student_id, 0), row)
        paths = {}
        result = {}
        for pair, row in selected.items():
            if review_exam_id is not None and row.status not in ("submitted", "auto_submitted"):
                continue
            key = row.source_id, row.page_view, row.shuffle_questions
            if key not in paths:
                try:
                    paths[key] = self._pdf_path(row, row if row.source_id is not None else None)
                except ExamNotFound as exc:
                    paths[key] = str(exc)
            if digest_only:
                # The stored digest describes the immutable PDF, never a DOCX preview.
                if row.kind == "pdf" and isinstance(paths[key], Path) and is_sha256(row.sha256):
                    result[pair] = row.sha256
            else:
                result[pair] = paths[key]
        return result

    def _pdf_path(self, paper, source) -> Path:
        if source is None:
            raise ExamNotFound("Kỳ thi không có tệp đề.")
        if source.kind == "docx" and paper.page_view and paper.shuffle_questions is False and is_sha256(source.sha256):
            cached = derived_root(self.storage_root) / source.sha256 / PREVIEW_NAME
            if cached.is_file():
                return cached
            raise ExamNotFound("Không tìm thấy bản xem cả trang. Bạn vẫn có thể xem từng câu.")
        if source.kind != "pdf":
            raise ExamNotFound("Kỳ thi không có tệp đề.")
        path = resolve_owned_file(self.storage_root, source.owner_id, source.storage_path)
        if path is None:
            raise ExamNotFound("Không tìm thấy tệp đề.")
        return path

    def paper_image(self, claims: AttemptClaims, reference: str) -> tuple[bytes, str]:
        if not docx_image_type(reference):
            raise ExamNotFound("Không tìm thấy ảnh trong đề thi.")
        paper, source = self._attempt_paper_and_source(claims)
        if source is None or source.kind != "docx":
            raise ExamNotFound("Không tìm thấy ảnh trong đề thi.")

        if reference not in paper_image_references(paper.structure):
            raise ExamNotFound("Không tìm thấy ảnh trong đề thi.")
        path = resolve_owned_file(self.storage_root, source.owner_id, source.storage_path)
        if path is None:
            raise ExamNotFound("Không tìm thấy tệp đề.")
        try:
            return read_docx_image(path, reference, derived_root(self.storage_root))
        except (SourceFileNotFoundError, SourceFileReadError, OfficeConversionFailed, OfficeConverterUnavailable) as error:
            raise ExamNotFound("Không đọc được ảnh trong đề thi.") from error

    # ----- trợ giúp -----
    def _require_review_attempt(self, exam_id: int, student_id: int, attempt_id: int | None):
        attempt = self.repository.get_review_attempt(exam_id, student_id, attempt_id)
        if attempt is None or attempt.status not in ("submitted", "auto_submitted"):
            raise ExamNotFound("Không tìm thấy bài đã nộp của bạn.")
        return attempt

    def _attempt_paper_and_source(self, claims: AttemptClaims):
        exam_id = self.repository.get_attempt_exam_id(claims.attempt_id, claims.student_id)
        allowed = (
            exam_id is not None
            and self.attempts.repo.is_student_active(claims.student_id)
            and self.attempts.repo.get_exam_status(exam_id) == "published"
        )
        paper = self.repository.get_exam_paper(exam_id) if allowed else None
        source = self.repository.get_source_file(paper.source_file_id) if paper and paper.source_file_id else None
        self.repository.db.rollback()
        return paper, source

    def _paper(self, exam_id: int, view: AttemptView) -> StudentPaper:
        row = self.repository.get_exam_paper(exam_id)
        self.repository.db.rollback()
        if row is None:
            raise NotAllowedToEnter("Kỳ thi chưa có đề.")
        return StudentPaper.model_validate(build_exam_paper(row, view.shuffle_seed, view.shuffle_version))

    def _state_fields(self, view: AttemptView, student_id: int) -> dict:
        return dict(
            attempt_id=view.id, status=view.status, started_at=view.started_at,
            deadline_at=view.deadline_at, server_now=self.now_fn(),
            answers=view.answers, answers_version=view.answers_version, write_epoch=view.write_epoch,
            takeover_required=view.takeover_required, receipt_code=view.receipt_code,
            attempt_token=issue_attempt_token(attempt_id=view.id, student_id=student_id, deadline_at=view.deadline_at),
            integrity=view.integrity,
        )

def _progress(progress: ProgressIn | None) -> Progress | None:
    if progress is None:
        return None
    return Progress(
        current_item=progress.current_item, item_ms=progress.item_ms, away_count=progress.away_count,
        away_ms=progress.away_ms, fullscreen_exit_count=progress.fullscreen_exit_count,
        offline_count=progress.offline_count,
    )
