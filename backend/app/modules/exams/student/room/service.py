"""Phòng thi phía học sinh: ghép lõi lượt thi (attempts) với đề và token lượt thi.

Không chứa quy tắc tranh chấp: bắt đầu, lưu, nộp, chuyển máy đều gọi AttemptService, nơi điều kiện nằm trong câu
lệnh SQL. Lớp này chỉ: chọn trường đề được phép cho học sinh xem, cấp và đổi token, ẩn điểm khi chưa tới giờ xem.
"""

from collections.abc import Callable
from datetime import datetime
from math import ceil
from pathlib import Path

from app.core.clock import center_local_now
from app.modules.exams.attempts.service import AttemptService, AttemptView, Progress
from app.modules.exams.attempts.token import AttemptClaims, issue_attempt_token, renewed_token, verify_attempt_token
from app.modules.exams.domain.deadline import in_lobby
from app.modules.exams.domain.errors import ExamNotFound, NotAllowedToEnter
from app.modules.exams.domain.grading import short_matches
from app.modules.exams.domain.paper_view import build_exam_paper
from app.modules.exams.source_files.docx_images import docx_image_type, paper_image_references, read_docx_image
from app.modules.exams.source_files.docx_preview import PREVIEW_NAME
from app.modules.exams.source_files.exceptions import (
    OfficeConversionFailed,
    OfficeConverterUnavailable,
    SourceFileNotFoundError,
    SourceFileReadError,
)
from app.modules.exams.source_files.libreoffice import derived_root, is_sha256
from app.modules.exams.source_files.repository import resolve_owned_file

from .repository import StudentRoomRepository
from .schemas import (
    AttemptState,
    AttemptTiming,
    EventsRequest,
    ProgressIn,
    Receipt,
    SaveRequest,
    SaveResponse,
    StartResponse,
    StudentExamItem,
    StudentExamReview,
    StudentPaper,
    StudentExamScore,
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
    def list_exams(self, student_id: int) -> list[StudentExamItem]:
        now = self.now_fn()
        items = []
        for row in self.repository.list_exams(student_id):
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
            items.append(StudentExamItem(
                exam_id=row.id, title=row.title, opens_at=row.opens_at, closes_at=row.closes_at,
                duration_minutes=row.duration_minutes, state=state, attempt_id=row.attempt_id,
                deadline_at=row.deadline_at, receipt_code=row.receipt_code,
                opens_in_seconds=max(0, ceil((row.opens_at - now).total_seconds())) if state == "lobby" else None,
            ))
        self.repository.db.rollback()
        return items

    def list_scores(self, student_id: int) -> list[StudentExamScore]:
        with self.repository.db.begin():
            return [StudentExamScore.model_validate(row._mapping) for row in self.repository.listed_scores(student_id)]

    # ----- vào phòng -----
    def start(self, exam_id: int, student_id: int, device_id: str) -> StartResponse:
        view = self.attempts.start(exam_id, student_id, device_id)
        paper = self._paper(exam_id, view)
        return StartResponse(**self._state(view, student_id).model_dump(), paper=paper)

    def take_over(self, claims: AttemptClaims, device_id: str) -> AttemptState:
        view = self.attempts.take_over(claims.attempt_id, claims.student_id, device_id)
        return self._state(view, claims.student_id)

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
            correct = self.repository.get_correct_answers(row.paper_id)
        paper = StudentPaper.model_validate(build_exam_paper(row, attempt.shuffle_seed, attempt.shuffle_version))
        short_answer_matches = None if correct is None else {
            question.id: short_matches(attempt.answers[question.id], correct[question.id])
            for section in paper.sections for question in section.questions
            if question.type == "short_answer" and question.id in attempt.answers and question.id in correct
        }
        result = StudentExamReview(
            paper=paper,
            receipt_code=attempt.receipt_code, score=attempt.score, max_score=attempt.max_score,
            answers=attempt.answers, correct_answers=correct, short_answer_matches=short_answer_matches,
        )
        self.repository.db.rollback()
        return result

    def review_source_claims(self, exam_id: int, student_id: int, attempt_id: int | None = None) -> AttemptClaims:
        attempt = self._require_review_attempt(exam_id, student_id, attempt_id)
        return AttemptClaims(attempt_id=attempt.id, student_id=student_id)

    # ----- làm bài -----
    def timing(self, claims: AttemptClaims) -> AttemptTiming:
        deadline = self.repository.get_active_attempt_deadline(claims.attempt_id, claims.student_id)
        self.repository.db.rollback()
        if deadline is None:
            raise NotAllowedToEnter("Lượt thi không còn mở.")
        return self._timing(claims, deadline)

    def _timing(self, claims: AttemptClaims, deadline: datetime) -> AttemptTiming:
        return AttemptTiming(
            deadline_at=deadline, server_now=self.now_fn(), attempt_token=renewed_token(claims, deadline),
        )

    def save(self, claims: AttemptClaims, request: SaveRequest) -> SaveResponse:
        progress = _progress(request.progress)
        version = self.attempts.sync(
            claims.attempt_id, claims.student_id, epoch=request.epoch, base_version=request.base_version,
            answers=request.answers, progress=progress,
        )
        deadline = self.attempts.current_deadline(claims.attempt_id, claims.student_id)
        return SaveResponse(answers_version=version, **self._timing(claims, deadline).model_dump())

    def submit(self, claims: AttemptClaims, request: SubmitRequest) -> Receipt:
        result = self.attempts.submit(
            claims.attempt_id, claims.student_id, epoch=request.epoch, answers=request.answers,
            request_id=request.request_id,
        )
        return Receipt(
            attempt_id=result.attempt_id, status=result.status, receipt_code=result.receipt_code,
            submitted_at=result.submitted_at, content_digest=result.content_digest, late=result.late,
            score=result.score, max_score=result.max_score,
        )

    def record_events(self, request: EventsRequest) -> int:
        claims = verify_attempt_token(request.attempt_token)
        return self.attempts.record_events(claims.attempt_id, claims.student_id, request.events)

    def paper_file(self, claims: AttemptClaims) -> Path:
        """Tệp PDF gốc của đề, chỉ cho em đang có lượt trong kỳ thi đó."""
        paper, source = self._attempt_paper_and_source(claims)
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

    def _state(self, view: AttemptView, student_id: int) -> AttemptState:
        return AttemptState(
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
