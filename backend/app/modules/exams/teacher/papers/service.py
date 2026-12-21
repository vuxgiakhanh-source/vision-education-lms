"""Lưu đề và khóa đáp án của giáo viên.

Điều kiện luôn đúng:
- Đề và khóa đáp án được ghi trong CÙNG một giao dịch: không có đề thiếu dòng khóa.
- `structure` không bao giờ chứa đáp án; đáp án chỉ nằm ở exam_answer_keys (API học sinh không đọc bảng này).
- Gửi lại cùng client_key trả lại đúng đề đã tạo, không tạo đề thứ hai.
- Đề đã khóa (đã gắn với kỳ thi phát hành) vẫn sửa được đáp án, nhưng phải đủ đáp án; bản cũ được giữ lại và mọi
  bài đã nộp được chấm lại ngay trong cùng giao dịch, nên không bài nào mang điểm theo đáp án đã bị thay.
- Tạo đề không tự đưa đề vào Kho: visibility mặc định 'private'.
- Thang điểm chỉ đổi được khi chưa kỳ thi nào dùng đề mở phòng hay có bài làm: mọi bài của một đề chấm cùng một thang.
"""

import hashlib
import json
from collections.abc import Callable, Sequence
from datetime import datetime
from typing import Any

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.models.exam_paper import ExamAnswerKey, ExamAnswerKeyRevision, ExamPaper
from app.modules.exams.attempts.service import AttemptService
from app.modules.exams.domain.answer_key import missing_questions
from app.modules.exams.domain.grading import DEFAULT_SCORING
from app.modules.exams.domain.scoring import clean_scale, scale_problems, suggest_scale

from .exceptions import (
    InvalidPaperError,
    InvalidScoringError,
    PaperConflictError,
    PaperNotFoundError,
    ScoringLockedError,
)
from .repository import PaperRepository
from .schemas import (
    DEFAULT_OPTIONS,
    DEFAULT_STATEMENTS,
    CreatePaperRequest,
    PaperResponse,
    PaperScoring,
    PaperScoringResponse,
    UpdatePaperAnswersRequest,
    UpdatePaperAnswersResponse,
    UpdatePaperScoringRequest,
)

_SOURCE_KIND_TO_PAPER_KIND = {"pdf": "pdf", "docx": "structured"}


class PaperService:
    def __init__(self, repository: PaperRepository, attempts: AttemptService) -> None:
        self.repository = repository
        self.attempts = attempts

    # ----- tạo đề -----
    def create(
        self, teacher_id: int, request: CreatePaperRequest, *,
        classification: dict[str, str | int] | None = None,
        question_topics: dict[str, str] | None = None,
        question_difficulties: dict[str, str] | None = None,
        bank_only: bool = False,
        imported_tags: dict | None = None,
        bank_tags: Callable[[], dict] | None = None,
    ) -> tuple[int, list[str]]:
        client_key = str(request.client_key)
        structure = _build_structure(request)
        if request.question_levels.keys() - {q["id"] for q in _questions(structure)}:
            raise InvalidPaperError("Mức độ chứa mã câu không thuộc đề.")
        if classification:
            structure["classification"] = classification
        key = _build_key(structure, dict(_answers_by_id(request)))
        scoring = _build_scoring(structure, request.scoring) if request.scoring else dict(DEFAULT_SCORING)
        try:
            with self.repository.transaction():
                existing = self.repository.get_by_client_key(teacher_id, client_key)
                if existing is not None:
                    return self._replay(existing)
                kind = self._paper_kind(teacher_id, request.source_file_id)
                question_classification = bank_tags() if bank_tags else (
                    imported_tags or self._classify_questions(teacher_id, structure, request.question_classification)
                )
                paper_id = self.repository.add(
                    ExamPaper(
                        created_by=teacher_id,
                        title=request.title,
                        source_file_id=request.source_file_id,
                        kind=kind,
                        structure=structure,
                        question_classification=question_classification or None,
                        question_topics=question_topics,
                        question_difficulties={**(question_difficulties or {}), **request.question_levels} or None,
                        structure_hash=_hash(structure),
                        status="draft",
                        version=1,
                        created_at=clock.center_local_now(),
                        visibility="bank" if bank_only else request.visibility,
                        practice_grade=0 if bank_only else None,
                        client_key=client_key,
                    ),
                    ExamAnswerKey(key=key, scoring=scoring, version=1),
                )
                return paper_id, missing_questions(_questions(structure), key)
        except IntegrityError:
            # Hai lần gửi cùng khóa có thể cùng thấy chưa có đề trước INSERT.
            existing = self.repository.get_by_client_key(teacher_id, client_key)
            if existing is not None:
                return self._replay(existing)
            raise

    def _classify_questions(self, teacher_id, structure, entries):
        if not entries:
            return {}
        known_questions = {question["id"] for question in _questions(structure)}
        folders = {node["id"]: node for node in self.repository.question_folders(teacher_id)}
        for question_id, tags in entries.items():
            knowledge = folders.get(tags.knowledge_id)
            chapter = folders.get(knowledge["parent"]) if knowledge else None
            if (question_id not in known_questions or not knowledge or knowledge["kind"] != "folder"
                    or not chapter or chapter["kind"] != "folder" or chapter["parent"] not in ("10", "11", "12")):
                raise InvalidPaperError(f"Câu {question_id}: bài kiến thức không còn hợp lệ. Kiểm tra lại cây kiến thức.")
            if tags.type_id:
                selected_type = folders.get(tags.type_id)
                if not selected_type or selected_type["kind"] != "type" or selected_type["parent"] != tags.knowledge_id:
                    raise InvalidPaperError(f"Câu {question_id}: dạng bài phải thuộc bài kiến thức đã chọn.")
        return {key: tags.model_dump() for key, tags in entries.items()}

    def _replay(self, paper: ExamPaper) -> tuple[int, list[str]]:
        key = self.repository.get_answer_key(paper.id)
        return paper.id, missing_questions(_questions(paper.structure), key.key if key else {})

    def _paper_kind(self, teacher_id: int, source_file_id: int | None) -> str:
        if source_file_id is None:
            return "structured"
        source_kind = self.repository.get_owned_source_kind(source_file_id, teacher_id)
        if source_kind is None:
            raise PaperNotFoundError("Không tìm thấy tệp đề.")
        if source_kind not in _SOURCE_KIND_TO_PAPER_KIND:
            raise InvalidPaperError("Loại tệp đề này chưa hỗ trợ lưu đề.")
        return _SOURCE_KIND_TO_PAPER_KIND[source_kind]

    # ----- đọc đề -----
    def get(self, teacher_id: int, paper_id: int) -> PaperResponse:
        paper = self.repository.get_owned(paper_id, teacher_id)
        if paper is None:
            raise PaperNotFoundError("Không tìm thấy đề.")
        key = self.repository.get_answer_key(paper.id)
        return _response(paper, key.key if key else {})

    # ----- bổ sung, sửa đáp án -----
    @staticmethod
    def topic_question_ids(paper) -> list[str]:
        return [question["id"] for section in paper.structure.get("sections", [])
                for question in section.get("questions", [])]

    @staticmethod
    def _practice_settings(paper):
        return {"grade": paper.practice_grade, "difficulties": paper.question_difficulties or {}}

    def read_topics(self, teacher_id, paper_id):
        paper = self.repository.get_owned(paper_id, teacher_id)
        if paper is None:
            raise PaperNotFoundError("Không tìm thấy đề.")
        return {"question_ids": self.topic_question_ids(paper), "topics": paper.question_topics or {},
                "practice": self._practice_settings(paper)}

    def save_topics(self, teacher_id, paper_id, request):
        with self.repository.transaction():
            paper = self.repository.get_owned(paper_id, teacher_id, for_update=True)
            if paper is None:
                raise PaperNotFoundError("Không tìm thấy đề.")
            topics = {key: " ".join(value.split()) for key, value in request.topics.items()}
            topics = {key: value for key, value in topics.items() if value}
            if set(topics).difference(self.topic_question_ids(paper)) or any(len(value) > 100 for value in topics.values()):
                raise InvalidPaperError("Mã câu hoặc tên chủ đề không hợp lệ.")
            current = paper.question_topics or {}
            if current != topics and current != request.previous_topics:
                raise PaperConflictError("Nhãn chủ đề đã thay đổi. Hãy mở lại đề.")
            if request.practice is not None:
                settings = request.practice
                if paper.visibility != "bank" or set(settings.difficulties).difference(self.topic_question_ids(paper)):
                    raise InvalidPaperError("Chỉ được cấu hình câu hỏi có trong Kho đề.")
                previous = request.previous_practice.model_dump() if request.previous_practice else None
                if self._practice_settings(paper) not in (previous, settings.model_dump()):
                    raise PaperConflictError("Thiết lập tự luyện đã thay đổi. Hãy mở lại đề.")
                paper.practice_grade = settings.grade
                paper.question_difficulties = settings.difficulties or None
            if request.classification_changes:
                known = set(self.topic_question_ids(paper))
                changes = request.classification_changes
                if paper.visibility != "bank" or not set(changes).issubset(known):
                    raise InvalidPaperError("Câu hỏi không thuộc đề trong kho.")
                valid = self._classify_questions(teacher_id, paper.structure,
                                                 {k: v for k, v in changes.items() if v})
                tags = dict(paper.question_classification or {})
                for key in changes:
                    old = tags.get(key, {})
                    current_tag = ({"knowledge_id": old["knowledge_id"], "type_id": old.get("type_id")}
                                   if "knowledge_id" in old else None)
                    previous_tag = request.previous_classification.get(key)
                    if current_tag not in (previous_tag.model_dump() if previous_tag else None, valid.get(key)):
                        raise PaperConflictError(f"Câu {key}: phân loại đã thay đổi. Hãy mở lại đề.")
                    if key in valid:
                        tags[key] = valid[key]
                    elif current_tag:
                        tags.pop(key)
                paper.question_classification = tags
            paper.question_topics = topics

    def update_answers(
        self, teacher_id: int, paper_id: int, request: UpdatePaperAnswersRequest
    ) -> UpdatePaperAnswersResponse:
        """Đề nháp: sửa tự do. Đề đã phát hành: giữ bản cũ, đổi đáp án và chấm lại mọi bài đã nộp, cùng một giao dịch.

        Thứ tự khóa: đề → mọi lượt thi dùng đề → dòng đáp án, giống thứ tự lượt → đáp án của nộp bài và quét chốt.
        Bài nộp đang chờ khóa lượt sẽ đọc đáp án mới sau khi giao dịch này xong.
        """
        with self.repository.transaction():
            paper = self.repository.get_owned(paper_id, teacher_id, for_update=True)
            if paper is None:
                raise PaperNotFoundError("Không tìm thấy đề.")
            if paper.version != request.version:
                raise PaperConflictError("Đề đã được sửa ở nơi khác. Hãy tải lại.")
            published = paper.status == "locked"
            attempts = self.attempts.lock_attempts_of_paper(paper.id) if published else []
            key_row = self._lock_answer_key(paper)
            old_key = key_row.key or {}
            merged = {q_id: entry for q_id, entry in old_key.items() if q_id not in request.answers}
            merged.update(_build_key(paper.structure, {k: v for k, v in request.answers.items() if v is not None}))
            if merged == old_key:
                return UpdatePaperAnswersResponse(**_response(paper, merged).model_dump(), regraded=0)
            if published:
                missing = missing_questions(_questions(paper.structure), merged)
                if missing:
                    raise InvalidPaperError("Đề đã phát hành phải có đủ đáp án, còn thiếu: " + ", ".join(missing) + ".")
            now = clock.center_local_now()
            if published:
                self.repository.add_key_revision(ExamAnswerKeyRevision(
                    paper_id=paper.id, version=key_row.version, key=old_key, replaced_by=teacher_id, replaced_at=now,
                ))
            key_row.key = merged
            key_row.version = (key_row.version or 0) + 1
            paper.version += 1
            regraded = self.attempts.regrade(attempts, key_row, now)
            return UpdatePaperAnswersResponse(**_response(paper, merged).model_dump(), regraded=regraded)

    # ----- thang điểm -----
    def get_scoring(self, teacher_id: int, paper_id: int) -> PaperScoringResponse:
        paper = self.repository.get_owned(paper_id, teacher_id)
        if paper is None:
            raise PaperNotFoundError("Không tìm thấy đề.")
        key = self.repository.get_answer_key(paper.id)
        exams = self.repository.exams_using(paper.id)
        reason = _scoring_block_reason(exams, clock.center_local_now())
        return _scoring_response(paper, key.scoring if key else {}, exams, reason)

    def update_scoring(self, teacher_id: int, paper_id: int, request: UpdatePaperScoringRequest) -> PaperScoringResponse:
        with self.repository.transaction():
            # Khóa đề trước: phát hành cũng khóa đề nên không kỳ thi nào phát hành xen giữa lúc kiểm và lúc ghi.
            paper = self.repository.get_owned(paper_id, teacher_id, for_update=True)
            if paper is None:
                raise PaperNotFoundError("Không tìm thấy đề.")
            if paper.version != request.version:
                raise PaperConflictError("Đề đã được sửa ở nơi khác. Hãy tải lại.")
            key_row = self._lock_answer_key(paper)
            exams = self.repository.exams_using(paper.id)
            reason = _scoring_block_reason(exams, clock.center_local_now())
            if reason is not None:
                raise ScoringLockedError(reason)
            scoring = _build_scoring(paper.structure, request.scoring)
            key_row.scoring = scoring
            key_row.version = (key_row.version or 0) + 1
            paper.version += 1
            return _scoring_response(paper, scoring, exams, None)

    def _lock_answer_key(self, paper: ExamPaper) -> ExamAnswerKey:
        key_row = self.repository.get_answer_key(paper.id, for_update=True)
        if key_row is None:  # đề tạo trước khi có module này: tạo dòng khóa mới
            key_row = ExamAnswerKey(paper_id=paper.id, key={}, scoring=dict(DEFAULT_SCORING), version=0)
            self.repository.db.add(key_row)
        return key_row


# ----- hàm thuần -----
def _build_structure(request: CreatePaperRequest) -> dict[str, Any]:
    sections = []
    for s_index, section in enumerate(request.sections, start=1):
        questions = []
        for q_index, question in enumerate(section.questions, start=1):
            item: dict[str, Any] = {"id": f"{s_index}.{q_index}", "number": question.number, "type": question.type}
            if question.type == "multiple_choice":
                item["options"] = list(question.options or DEFAULT_OPTIONS)
            if question.type == "true_false":
                item["statements"] = list(question.statements or DEFAULT_STATEMENTS)
            if question.page is not None:
                item["page"] = question.page
            if question.top is not None:
                item["top"] = question.top
            if question.content is not None:
                item["content"] = question.content.model_dump()
            questions.append(item)
        sections.append({"title": section.title, "questions": questions})
    return {"sections": sections}


def _answers_by_id(request: CreatePaperRequest):
    for s_index, section in enumerate(request.sections, start=1):
        for q_index, question in enumerate(section.questions, start=1):
            if question.answer is not None:
                yield f"{s_index}.{q_index}", question.answer


def _questions(structure: dict[str, Any]) -> list[dict[str, Any]]:
    return [q for section in structure.get("sections", []) for q in section.get("questions", [])]


def _build_key(structure: dict[str, Any], answers: dict[str, Any]) -> dict[str, Any]:
    by_id = {q["id"]: q for q in _questions(structure)}
    key: dict[str, Any] = {}
    for q_id, answer in answers.items():
        question = by_id.get(q_id)
        if question is None:
            raise InvalidPaperError(f"Đề không có câu {q_id}.")
        kind = question["type"]
        label = f"Câu {question['number']} (phần {q_id.split('.')[0]})"
        if kind == "multiple_choice":
            if not isinstance(answer, str) or answer not in question["options"]:
                raise InvalidPaperError(f"{label}: đáp án phải là một phương án có trên đề.")
            key[q_id] = {"type": kind, "correct": answer}
        elif kind == "true_false":
            if not isinstance(answer, dict) or set(answer) != set(question["statements"]):
                raise InvalidPaperError(f"{label}: phải chọn đúng hoặc sai cho đủ mọi ý.")
            key[q_id] = {"type": kind, "correct": {k: bool(answer[k]) for k in question["statements"]}}
        else:
            values = answer if isinstance(answer, list) else [answer]
            if not values or not all(isinstance(v, str) and v.strip() for v in values):
                raise InvalidPaperError(f"{label}: đáp án trả lời ngắn không được để trống.")
            key[q_id] = {"type": kind, "correct": values if isinstance(answer, list) else answer}
    return key


def _build_scoring(structure: dict[str, Any], scoring: PaperScoring) -> dict[str, Any]:
    """Thang ở dạng lưu. Thang sai thì báo đủ lỗi một lượt, không ghi gì."""
    data = scoring.model_dump(mode="json", exclude_none=True)
    problems = scale_problems(structure, data)
    if problems:
        raise InvalidScoringError(problems)
    return clean_scale(structure, data)


def _hash(structure: dict[str, Any]) -> str:
    canonical = json.dumps(structure, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _response(paper: ExamPaper, key: dict[str, Any]) -> PaperResponse:
    structure = paper.structure or {"sections": []}
    return PaperResponse(
        paper_id=paper.id,
        title=paper.title,
        kind=paper.kind,
        source_file_id=paper.source_file_id,
        visibility=paper.visibility,
        status=paper.status,
        version=paper.version,
        sections=structure.get("sections", []),
        question_classification={key: tag for key, tag in (paper.question_classification or {}).items()
                                 if "knowledge_id" in tag},
        question_chapters={key: tag["chapter_id"] for key, tag in (paper.question_classification or {}).items()
                           if "chapter_id" in tag},
        question_levels=paper.question_difficulties or {},
        answers={q_id: entry["correct"] for q_id, entry in key.items()},
        missing=missing_questions(_questions(structure), key),
    )


def _scoring_block_reason(exams: Sequence[Any], now: datetime) -> str | None:
    # Kỳ đã hủy vẫn chặn khi có bài làm: bài của nó còn được chấm lại (quét chốt, nhận bài nộp muộn).
    if any(exam.has_attempt for exam in exams):
        return "Đã có học sinh làm bài với đề này, không đổi thang điểm được nữa."
    if any(exam.status == "published" and exam.opens_at <= now for exam in exams):
        return "Đã có kỳ thi dùng đề này mở phòng, không đổi thang điểm được nữa."
    return None


def _scoring_response(
    paper: ExamPaper, scoring: dict[str, Any], exams: Sequence[Any], blocked_reason: str | None
) -> PaperScoringResponse:
    custom = "total" in scoring
    return PaperScoringResponse(
        paper_id=paper.id,
        version=paper.version,
        custom=custom,
        scoring=scoring if custom else suggest_scale(paper.structure),
        editable=blocked_reason is None,
        blocked_reason=blocked_reason,
        exam_count=sum(exam.status == "published" for exam in exams),
    )
