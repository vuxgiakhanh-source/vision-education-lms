"""Phòng thi phía học sinh: ghép lõi lượt thi (attempts) với đề và token lượt thi.

Không chứa quy tắc tranh chấp: bắt đầu, lưu, nộp, chuyển máy đều gọi AttemptService, nơi điều kiện nằm trong câu
lệnh SQL. Lớp này chỉ: chọn trường đề được phép cho học sinh xem, cấp và đổi token, ẩn điểm khi chưa tới giờ xem.
"""

from collections.abc import Callable
from datetime import datetime
from pathlib import Path

from app.core.clock import center_local_now
from app.modules.exams.attempts.service import AttemptService, AttemptView, Progress, SubmitResult
from app.modules.exams.attempts.token import AttemptClaims, issue_attempt_token, renewed_token, verify_attempt_token
from app.modules.exams.domain.errors import ExamNotFound, NotAllowedToEnter
from app.modules.exams.docx_images import docx_image_type, read_docx_image
from app.modules.exams.teacher.imports.exceptions import SourceFileNotFoundError, SourceFileReadError
from app.modules.exams.teacher.imports.storage import resolve_owned_file

from .repository import StudentRoomRepository
from .schemas import (
    AttemptState,
    EventsRequest,
    ProgressIn,
    Receipt,
    SaveRequest,
    SaveResponse,
    StartResponse,
    StudentExamItem,
    StudentPaper,
    SubmitRequest,
)

# Trường của câu hỏi học sinh được thấy. Danh sách cho phép (không phải danh sách cấm) để trường mới thêm vào
# structure sau này, kể cả lỡ chứa đáp án, không tự lộ ra.
_STUDENT_QUESTION_FIELDS = ("id", "number", "type", "options", "statements", "page", "content")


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
            elif now < row.opens_at:
                state = "upcoming"
            elif now <= row.closes_at:
                state = "open"
            else:
                state = "closed"
            items.append(StudentExamItem(
                exam_id=row.id, title=row.title, opens_at=row.opens_at, closes_at=row.closes_at,
                duration_minutes=row.duration_minutes, state=state, attempt_id=row.attempt_id,
                deadline_at=row.deadline_at, receipt_code=row.receipt_code,
            ))
        self.repository.db.rollback()
        return items

    # ----- vào phòng -----
    def start(self, exam_id: int, student_id: int, device_id: str) -> StartResponse:
        view = self.attempts.start(exam_id, student_id, device_id)
        paper = self._paper(exam_id)
        return StartResponse(**self._state(view, student_id).model_dump(), paper=paper)

    def take_over(self, claims: AttemptClaims, device_id: str) -> AttemptState:
        view = self.attempts.take_over(claims.attempt_id, claims.student_id, device_id)
        return self._state(view, claims.student_id)

    # ----- làm bài -----
    def save(self, claims: AttemptClaims, request: SaveRequest) -> SaveResponse:
        progress = _progress(request.progress)
        version = self.attempts.sync(
            claims.attempt_id, claims.student_id, epoch=request.epoch, base_version=request.base_version,
            answers=request.answers, progress=progress,
        )
        deadline = self.attempts.current_deadline(claims.attempt_id, claims.student_id)
        return SaveResponse(
            answers_version=version, deadline_at=deadline, server_now=self.now_fn(),
            attempt_token=renewed_token(claims, deadline),
        )

    def submit(self, claims: AttemptClaims, request: SubmitRequest) -> Receipt:
        result = self.attempts.submit(
            claims.attempt_id, claims.student_id, epoch=request.epoch, answers=request.answers,
            request_id=request.request_id,
        )
        return self._receipt(result)

    def record_events(self, request: EventsRequest) -> int:
        claims = verify_attempt_token(request.attempt_token)
        return self.attempts.record_events(claims.attempt_id, claims.student_id, request.events)

    def paper_file(self, claims: AttemptClaims) -> Path:
        """Tệp PDF gốc của đề, chỉ cho em đang có lượt trong kỳ thi đó."""
        _, source = self._attempt_paper_and_source(claims)
        if source is None or source.kind != "pdf":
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

        references = set()
        for section in (paper.structure or {}).get("sections", []):
            for question in section.get("questions", []):
                content = question.get("content") or {}
                for blocks in (content.get("stem", []), *content.get("options", {}).values()):
                    references.update(block.get("ref") for block in blocks if block.get("kind") in ("image", "formula"))
        if reference not in references:
            raise ExamNotFound("Không tìm thấy ảnh trong đề thi.")
        path = resolve_owned_file(self.storage_root, source.owner_id, source.storage_path)
        if path is None:
            raise ExamNotFound("Không tìm thấy tệp đề.")
        try:
            return read_docx_image(path, reference)
        except (SourceFileNotFoundError, SourceFileReadError) as error:
            raise ExamNotFound("Không đọc được ảnh trong đề thi.") from error

    # ----- trợ giúp -----
    def _attempt_paper_and_source(self, claims: AttemptClaims):
        exam_id = self.repository.get_attempt_exam_id(claims.attempt_id, claims.student_id)
        paper = self.repository.get_exam_paper(exam_id) if exam_id else None
        source = self.repository.get_source_file(paper.source_file_id) if paper and paper.source_file_id else None
        self.repository.db.rollback()
        return paper, source

    def _paper(self, exam_id: int) -> StudentPaper:
        row = self.repository.get_exam_paper(exam_id)
        self.repository.db.rollback()
        if row is None:
            raise NotAllowedToEnter("Kỳ thi chưa có đề.")
        sections = [
            {
                "title": section.get("title", ""),
                "questions": [
                    {k: q[k] for k in _STUDENT_QUESTION_FIELDS if k in q} for q in section.get("questions", [])
                ],
            }
            for section in (row.structure or {}).get("sections", [])
        ]
        return StudentPaper(kind=row.kind, title=row.title, sections=sections, has_file=row.source_file_id is not None)

    def _state(self, view: AttemptView, student_id: int) -> AttemptState:
        return AttemptState(
            attempt_id=view.id, status=view.status, started_at=view.started_at,
            deadline_at=view.deadline_at, server_now=self.now_fn(),
            answers=view.answers, answers_version=view.answers_version, write_epoch=view.write_epoch,
            takeover_required=view.takeover_required, receipt_code=view.receipt_code,
            attempt_token=issue_attempt_token(attempt_id=view.id, student_id=student_id, deadline_at=view.deadline_at),
            integrity=view.integrity,
        )

    def _receipt(self, result: SubmitResult) -> Receipt:
        visible_at = self.repository.get_results_visible_at(result.attempt_id)
        self.repository.db.rollback()
        show = visible_at is not None and visible_at <= self.now_fn()
        return Receipt(
            attempt_id=result.attempt_id, status=result.status, receipt_code=result.receipt_code,
            submitted_at=result.submitted_at, content_digest=result.content_digest, late=result.late,
            score=result.score if show else None, max_score=result.max_score if show else None,
        )


def _progress(progress: ProgressIn | None) -> Progress | None:
    if progress is None:
        return None
    return Progress(
        current_item=progress.current_item, item_ms=progress.item_ms, away_count=progress.away_count,
        away_ms=progress.away_ms, fullscreen_exit_count=progress.fullscreen_exit_count,
        offline_count=progress.offline_count,
    )

