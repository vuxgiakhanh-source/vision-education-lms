"""Tự luyện trên đề của cô và đề riêng của học sinh.

Mỗi yêu cầu vào một lượt đều làm theo thứ tự: tìm lượt của chính em, chốt lượt nếu đã hết giờ (không có tiến trình
quét nền), rồi kiểm lại đề còn mở cho em luyện. Đề thôi mở thì hủy lượt đang làm và từ chối ngay.
Chốt lượt và lưu bài là câu UPDATE có điều kiện (đang làm, đúng phiên bản), nên hai yêu cầu cùng lúc không chấm hai lần.
"""

import json
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.models.practice import PracticeAttempt, PracticeQuestionEvent
from app.modules.exams.domain.answers import validate_answers
from app.modules.exams.domain.deadline import DEFAULT_GRACE_SECONDS
from app.modules.exams.domain.errors import InvalidAnswers
from app.modules.exams.domain.grading import question_result
from app.modules.exams.domain.paper_view import build_exam_paper
from app.modules.exams.domain.question_edits import edit_plain_text
from app.modules.exams.source_files.docx_images import docx_image_type, paper_image_references, read_docx_image
from app.modules.exams.source_files.exceptions import (
    OfficeConversionFailed,
    OfficeConverterUnavailable,
    SourceFileNotFoundError,
    SourceFileReadError,
)
from app.modules.exams.source_files.libreoffice import derived_root
from app.modules.exams.source_files.repository import resolve_owned_file
from app.modules.exams.student.room.schemas import StudentPaper

from .exceptions import PracticeAttemptClosed, PracticeNotFound, PracticePaperClosed, PracticeVersionConflict
from .repository import StudentPracticeRepository
from .schemas import (
    BankQuestion,
    QuestionAction,
    PracticeAttemptState,
    PracticeHistoryItem,
    PersonalPracticePaper,
    PracticePaper,
    PracticeResult,
    PracticeSaveRequest,
    PracticeSaveResponse,
    PracticeSubmitRequest,
    StudentPracticePapers,
)

GRACE = timedelta(seconds=DEFAULT_GRACE_SECONDS)
# Vẫn nhận bài trong cả GRACE, nhưng chỉ ghi "Nộp muộn" khi trễ quá LATE_AFTER để bài tự nộp lúc hết giờ (có độ trễ mạng) không bị tính muộn.
LATE_AFTER = timedelta(seconds=5)
FINISHED = ("submitted", "auto_submitted")


def _now() -> datetime:
    # Cột DATETIME không lưu phần lẻ giây (MySQL còn làm tròn lên): bỏ trước để phản hồi đầu khớp dữ liệu đã lưu và
    # so sánh nộp muộn không lệch. Riêng server_now gửi về máy em giữ phần lẻ (_server_now) để đồng hồ không chậm tới 1 giây.
    return clock.center_local_now().replace(microsecond=0)


def _server_now() -> datetime:
    return clock.center_local_now()


def count_questions(structure: Any) -> int:
    sections = structure.get("sections") if isinstance(structure, dict) else None
    return sum(len(section.get("questions") or []) for section in sections or [])


def _questions(structure: Any) -> list[dict]:
    return [q for section in (structure or {}).get("sections", []) for q in section.get("questions", [])]


class StudentPracticeService:
    def __init__(self, repo: StudentPracticeRepository, storage_root: Path | None = None):
        self.repo = repo
        self.db = repo.db
        self.storage_root = storage_root

    def _settle_expired(self, student_id: int, now: datetime) -> None:
        expired = self.repo.expired_attempts(student_id, now - GRACE)
        for attempt in expired:
            self._settle(attempt, now)
        if expired:
            self.db.commit()

    def history(self, student_id: int) -> list[PracticeHistoryItem]:
        now = _now()
        self._settle_expired(student_id, now)
        grade = self.repo.grade(student_id)
        if grade is None:
            return []
        since = now.replace(hour=0, minute=0, second=0) - timedelta(days=29)
        history = []
        for attempt, visibility in self.repo.history(student_id, grade, since, now):
            questions = attempt.results["questions"]
            checked = sum(item["status"] != "blank" for item in questions.values())
            pending = 0
            if len(questions) < attempt.question_count:
                paper = self.repo.paper_structure(attempt.paper_id)
                for question in _questions(paper.structure):
                    key = question["id"]
                    answer = attempt.answers.get(key)
                    if key not in questions and (answer.strip() if isinstance(answer, str) else answer):
                        pending += 1
            elapsed = min(attempt.submitted_at, attempt.deadline_at) - attempt.started_at
            history.append(PracticeHistoryItem(
                attempt_id=attempt.id, paper_id=attempt.paper_id, paper_title=attempt.paper_title,
                available=visibility == "bank", submitted_at=attempt.submitted_at, days_ago=(now.date() - attempt.submitted_at.date()).days,
                seconds=max(0, int(elapsed.total_seconds())), correct=attempt.correct_count, checked=checked,
                practiced=min(attempt.question_count, checked + pending), question_count=attempt.question_count,
            ))
        return history

    def bank(self, student_id: int, *, include_hidden: bool = False) -> list[BankQuestion]:
        now = _now()
        self._settle_expired(student_id, now)
        grade = self.repo.grade(student_id)
        if grade is None:
            return []
        entries = {}
        by_position = {}
        for paper in self.repo.bank_papers(student_id, grade, now):
            owner = "student" if paper.created_by == student_id else "teacher"
            labels = paper.structure.get("classification", {}) if owner == "student" else {}
            for question in _questions(paper.structure):
                position = (paper.id, question["id"])
                # PDF và ảnh phụ thuộc tệp nguồn. Không gộp câu chỉ vì cùng số thứ tự hoặc tên ảnh.
                content = question.get("content") or {}
                text = edit_plain_text(content.get("edits", {}).get("stem") or "") or " ".join(
                    block.get("text") or block.get("latex", "") for block in content.get("stem", [])
                )
                key = _question_identity(paper, question) if owner == "student" else position
                if key not in entries:
                    entries[key] = BankQuestion(
                        paper_id=paper.id, title=text.strip() or f"{paper.title} · Câu {question['number']}",
                        grade=labels.get("grade", grade), owner=owner, kind=paper.kind, question=question,
                        chapter=labels.get("chapter", "").strip(), topic=labels.get("topic", "").strip(),
                    )
                by_position[position] = entries[key]

        hidden = set()
        outcomes = []
        for row in self.repo.bank_attempts(student_id):
            for qid, given in row.answers.items():
                item = by_position.get((row.paper_id, qid))
                status = row.results["questions"].get(qid, {}).get("status")
                if item and status != "blank" and (given.strip() if isinstance(given, str) else given):
                    outcomes.append((row.submitted_at, item, status))
        for event in self.repo.question_events(student_id):
            item = by_position.get((event.paper_id, event.question_id))
            if item is None:
                continue
            if event.action == "remove":
                hidden.add((item.paper_id, item.question.id))
            elif event.action == "tag":
                item.chapter, item.topic = event.data["chapter"], event.data["topic"]
            elif event.action == "answer":
                status = event.data.get("status")
                outcomes.append((event.created_at, item, status))
                days = (now.date() - event.created_at.date()).days
                if 0 <= days < 30:
                    item.singles.append((event.created_at.date().isoformat(), days, status == "correct" if status else None))
        for at, item, status in sorted(outcomes, key=lambda outcome: outcome[0]):
            if status:
                item.status = "correct" if status == "correct" else "incorrect"
                days = (now.date() - at.date()).days
                if 0 <= days < 30:
                    item.checks.append((days, status == "correct"))
            elif item.status == "unattempted":
                item.status = "pending"
        return [item for item in entries.values() if include_hidden or (item.paper_id, item.question.id) not in hidden]

    def bank_source(self, student_id: int, paper_id: int):
        grade = self.repo.grade(student_id)
        paper = self.repo.paper_structure(paper_id)
        if grade is None or not paper or (
            paper.created_by != student_id and not self.repo.is_open(student_id, paper_id, grade, _now())
        ):
            raise PracticeNotFound("Câu hỏi không còn khả dụng.")
        return paper

    def question_action(self, student_id: int, paper_id: int, qid: str, request: QuestionAction) -> dict:
        paper = self.bank_source(student_id, paper_id)
        question = next((q for q in _questions(paper.structure) if q["id"] == qid), None)
        if question is None:
            raise PracticeNotFound("Không tìm thấy câu hỏi.")
        client_key = str(request.client_key)
        previous = self.repo.question_event(student_id, client_key)
        if previous:
            if (previous.paper_id, previous.question_id, previous.action) != (paper_id, qid, request.action):
                raise InvalidAnswers("Yêu cầu này đã dùng cho thao tác khác.")
            return previous.data
        data = {}
        if request.action == "tag":
            data = {"chapter": request.chapter.strip(), "topic": request.topic.strip()}
            if data["topic"] and not data["chapter"]:
                raise InvalidAnswers("Hãy chọn chương cho dạng bài.")
        elif request.action == "key":
            data = self._supply_key(student_id, paper_id, question, request.answer)
        elif request.action == "answer":
            answer = request.answer
            if not (answer.strip() if isinstance(answer, str) else answer):
                raise InvalidAnswers("Hãy nhập đáp án.")
            validate_answers({qid: answer})
            key = self.repo.answer_key(paper_id)
            entry = key.key.get(qid) if key else None
            data = {"answer": answer}
            if entry:
                result = question_result(entry, answer)
                if result.status == "blank":
                    raise InvalidAnswers("Đáp án không đúng định dạng.")
                data.update(status=result.status, right=result.right, total=result.total, correct=entry["correct"])
        self.db.add(PracticeQuestionEvent(
            student_id=student_id, paper_id=paper_id, question_id=qid, action=request.action,
            client_key=client_key, created_at=_now(), data=data,
        ))
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            previous = self.repo.question_event(student_id, client_key)
            if previous is None:
                raise
            if (previous.paper_id, previous.question_id, previous.action) != (paper_id, qid, request.action):
                raise InvalidAnswers("Yêu cầu này đã dùng cho thao tác khác.")
            return previous.data
        return data

    def _supply_key(self, student_id: int, paper_id: int, question: dict, answer) -> dict:
        """Chỉ bổ sung đáp án còn thiếu của chính em, đối chiếu bài gần nhất."""
        qid = question["id"]
        key = self.repo.personal_key_for_update(student_id, paper_id)
        if key is None:
            raise PracticeNotFound("Không tìm thấy đề của em.")
        if qid in key.key:
            if key.key[qid]["correct"] == answer:
                return {"correct": answer}
            raise InvalidAnswers("Câu này đã có đáp án.")
        kind = question["type"]
        if kind == "true_false":
            valid = isinstance(answer, dict) and set(answer) == set(question["statements"])
        elif kind == "multiple_choice":
            valid = answer in question["options"]
        else:
            valid = isinstance(answer, str) and 0 < len(answer.strip()) <= 50
        if not valid:
            raise InvalidAnswers("Hãy nhập đủ đáp án cho câu này.")
        entry = {"type": kind, "correct": answer}
        key.key = {**key.key, qid: entry}
        key.version += 1
        self.db.flush()
        attempt = self.repo.latest_finished(student_id, paper_id)
        if attempt is not None:
            values = self._grade(paper_id, attempt.answers)
            attempt.results = values["results"]
            attempt.correct_count = values["correct_count"]
            attempt.answer_key_version = values["answer_key_version"]
        single = self.repo.latest_single(student_id, paper_id, qid)
        if single is not None:
            result = question_result(entry, single.data["answer"])
            single.data = {**single.data, "status": result.status, "right": result.right,
                           "total": result.total, "correct": answer}
            return single.data
        return {"correct": answer}

    def remove_paper(self, student_id: int, paper_id: int) -> None:
        self._settle_expired(student_id, _now())
        if not self.repo.remove_paper(student_id, paper_id):
            raise PracticeNotFound("Không tìm thấy đề của em.")
        self.repo.cancel_open(student_id, paper_id)
        self.db.commit()

    def papers(self, student_id: int) -> StudentPracticePapers:
        grade = self.repo.grade(student_id)
        now = _now()
        self._settle_expired(student_id, now)
        rows = self.repo.teacher_papers(grade, now) if grade is not None else []
        statuses = {}
        for paper_id, status in self.repo.paper_statuses(student_id):
            if status == "in_progress":
                statuses[paper_id] = "in-progress"
            else:
                statuses.setdefault(paper_id, "attempted")
        # structure chỉ dùng để đếm câu, không gửi xuống trình duyệt.
        papers = [
            PracticePaper(id=paper_id, title=title, kind=kind, question_count=count_questions(structure),
                          duration_minutes=duration, status=statuses.get(paper_id, "unattempted"))
            for paper_id, title, kind, structure, duration in rows
        ]
        if grade is not None:
            papers.extend(
                PersonalPracticePaper(id=paper_id, title=title, kind=kind, question_count=count_questions(structure),
                                      duration_minutes=None, status=statuses.get(paper_id, "unattempted"))
                for paper_id, title, kind, structure, _ in self.repo.personal_papers(student_id)
            )
        labels = {}
        for paper_id, qid, data in self.repo.chapter_labels(student_id):
            labels.setdefault(paper_id, {})[qid] = data["chapter"]
        for paper in papers:
            paper.chapters = sorted({name for name in labels.get(paper.id, {}).values() if name})
        return StudentPracticePapers(grade=grade, papers=papers)

    # ----- lượt luyện -----
    def start(self, student_id: int, paper_id: int, duration: int | None = None) -> PracticeAttemptState:
        """Mở lượt mới, hoặc trả lượt đang làm của đề này (bấm Bắt đầu lặp hay hai tab vẫn chỉ một lượt)."""
        now = _now()
        current = self.repo.open_attempt(student_id, paper_id)
        if current is not None:
            current = self._settle(current, now)
        grade = self.repo.grade(student_id)
        paper = self.repo.practice_paper(student_id, paper_id, grade, now) if grade is not None else None
        if paper is None:
            self.repo.cancel_open(student_id, paper_id)
            self.db.commit()
            raise PracticeNotFound("Đề này không mở cho em luyện.")
        if current is None or current.status != "in_progress":
            minutes = duration if paper.created_by == student_id else paper.duration
            if not minutes:
                raise InvalidAnswers("Hãy chọn thời lượng luyện tập.")
            current = self._create(student_id, paper, now, minutes)
        state = self._state(current, now)
        self.db.commit()
        return state

    def visible_states(self, pairs: set[tuple[int, int]]):
        now = _now()
        states = {}
        for row in self.repo.visible_attempts(pairs, now):
            attempt = row[0]
            # Chốt hết giờ hoặc xử lý đề đóng trong giao dịch riêng của từng em.
            if attempt.status in FINISHED or (
                attempt.status == "in_progress" and now <= attempt.deadline_at + GRACE
            ):
                states[attempt.student_id, attempt.id] = self._state(attempt, now, row)
        return states

    def get(self, student_id: int, attempt_id: int) -> PracticeAttemptState:
        now = _now()
        attempt = self._load(student_id, attempt_id, now)
        state = self._state(attempt, now)
        self.db.commit()
        return state

    def save(self, student_id: int, attempt_id: int, request: PracticeSaveRequest) -> PracticeSaveResponse:
        validate_answers(request.answers)
        now = _now()
        attempt = self._load(student_id, attempt_id, now)
        _require_open(attempt)
        if self.repo.save_answers(attempt.id, student_id, request.version, request.answers, now - GRACE) == 1:
            deadline = attempt.deadline_at
            self.db.commit()
            return PracticeSaveResponse(answers_version=request.version + 1, deadline_at=deadline, server_now=_server_now())
        attempt = self._settle(self.repo.attempt(attempt_id, student_id, lock=True), now)
        self.db.commit()
        _require_open(attempt)
        # Phản hồi lần lưu trước bị mất, máy gửi lại đúng nội dung: coi như đã lưu.
        if attempt.answers_version == request.version + 1 and attempt.answers == request.answers:
            return PracticeSaveResponse(answers_version=attempt.answers_version, deadline_at=attempt.deadline_at, server_now=_server_now())
        raise PracticeVersionConflict(attempt.answers, attempt.answers_version)

    def submit(self, student_id: int, attempt_id: int, request: PracticeSubmitRequest) -> PracticeAttemptState:
        """Nộp lại lượt đã nộp trả đúng kết quả cũ, không chấm lại."""
        if request.answers is not None:
            validate_answers(request.answers)
        now = _now()
        attempt = self._load(student_id, attempt_id, now)
        if attempt.status == "in_progress":
            if request.version is not None and request.version != attempt.answers_version:
                raise PracticeVersionConflict(attempt.answers, attempt.answers_version)
            answers = attempt.answers if request.answers is None else request.answers
            paper = self.repo.grading_paper(attempt.paper_id)
            values = dict(status="submitted", submitted_at=now, answers=answers,
                          answers_version=attempt.answers_version + (request.answers is not None),
                          **self._grade(attempt.paper_id, answers, paper))
            if self.repo.finish(attempt.id, student_id, attempt.answers_version, **values) == 1:
                # UPDATE đã ghi đúng phiên bản. Dựng phản hồi từ các giá trị vừa ghi.
                self.db.expunge(attempt)
                for field, value in values.items():
                    setattr(attempt, field, value)
                state = self._state(attempt, now, paper)
                self.db.commit()
                return state
            # Thua tranh chấp (yêu cầu nộp khác vừa chốt) thì đọc khóa để thấy kết quả của yêu cầu kia.
            attempt = self.repo.attempt(attempt_id, student_id, lock=True)
        if attempt.status == "in_progress":
            # Một lần lưu khác vừa chen vào giữa lúc đọc và lúc chốt.
            self.db.rollback()
            raise PracticeVersionConflict(attempt.answers, attempt.answers_version)
        if attempt.status not in FINISHED:
            self.db.rollback()
            raise PracticeAttemptClosed("Lượt luyện đã bị hủy.", attempt.status)
        state = self._state(attempt, now)
        self.db.commit()
        return state

    def paper_file(self, student_id: int, attempt_id: int) -> Path:
        return self.source_pdf(self._source(student_id, attempt_id))

    def source_pdf(self, source) -> Path:
        if source is None or source.source_kind != "pdf":
            raise PracticeNotFound("Đề không có tệp PDF.")
        path = resolve_owned_file(self.storage_root, source.owner_id, source.storage_path)
        if path is None:
            raise PracticeNotFound("Không tìm thấy tệp đề.")
        return path

    def paper_image(self, student_id: int, attempt_id: int, reference: str) -> tuple[bytes, str]:
        return self.source_image(self._source(student_id, attempt_id), reference)

    def source_image(self, source, reference: str) -> tuple[bytes, str]:
        if not docx_image_type(reference):
            raise PracticeNotFound("Không tìm thấy ảnh trong đề.")
        if source is None or source.source_kind != "docx" or reference not in paper_image_references(source.structure):
            raise PracticeNotFound("Không tìm thấy ảnh trong đề.")
        path = resolve_owned_file(self.storage_root, source.owner_id, source.storage_path)
        if path is None:
            raise PracticeNotFound("Không tìm thấy tệp đề.")
        try:
            return read_docx_image(path, reference, derived_root(self.storage_root))
        except (SourceFileNotFoundError, SourceFileReadError, OfficeConversionFailed, OfficeConverterUnavailable) as error:
            raise PracticeNotFound("Không đọc được ảnh trong đề.") from error

    # ----- trợ giúp -----
    def _load(self, student_id: int, attempt_id: int, now: datetime) -> PracticeAttempt:
        """Lượt của chính em, đã chốt nếu hết giờ, và đề vẫn mở cho em luyện."""
        row = self.repo.attempt_access(attempt_id, student_id, now)
        if row is None:
            raise PracticeNotFound("Không tìm thấy lượt luyện.")
        attempt, available = row
        # Hết giờ thì chốt trước, kể cả khi đề vừa đóng: bài đã làm trong giờ được chấm và giữ lại, chỉ bị ẩn (410)
        # cho tới khi đề mở lại. Lượt còn trong giờ mà đề đóng thì bị hủy.
        expired = attempt.status == "in_progress" and now > attempt.deadline_at + GRACE
        attempt = self._settle(attempt, now)
        if not available:
            self.repo.cancel_open(student_id, attempt.paper_id)
            self.db.commit()
            raise PracticePaperClosed("Đề này đã thôi mở cho em luyện.")
        # Giữ lại việc chốt lượt hết giờ kể cả khi bước sau từ chối yêu cầu.
        if expired:
            self.db.commit()
        return attempt

    def _source(self, student_id: int, attempt_id: int):
        attempt = self._load(student_id, attempt_id, _now())
        source = self.repo.paper_structure(attempt.paper_id)
        self.db.commit()
        return source if source is not None and source.source_file_id is not None else None

    def _settle(self, attempt: PracticeAttempt, now: datetime) -> PracticeAttempt:
        """Hết giờ (kể cả ân hạn) mà chưa nộp: chấm bản đã lưu cuối cùng."""
        if attempt.status != "in_progress" or now <= attempt.deadline_at + GRACE:
            return attempt
        values = self._grade(attempt.paper_id, attempt.answers)
        self.repo.finish(attempt.id, attempt.student_id, attempt.answers_version, status="auto_submitted",
                         submitted_at=attempt.deadline_at, **values)
        return self.repo.attempt(attempt.id, attempt.student_id, lock=True)

    def _create(self, student_id: int, paper, now: datetime, minutes: int) -> PracticeAttempt:
        attempt = PracticeAttempt(
            student_id=student_id, paper_id=paper.id, paper_title=paper.title,
            question_count=count_questions(paper.structure), duration_minutes=minutes, started_at=now,
            deadline_at=now + timedelta(minutes=minutes), status="in_progress", open_key=1, answers={},
            answers_version=0,
        )
        try:
            with self.db.begin_nested():
                self.repo.add_attempt(attempt)
            return attempt
        except IntegrityError:
            # Yêu cầu khác vừa mở lượt cho đề này: dùng lượt đó (đọc khóa, xem chú thích ở repository.attempt).
            current = self.repo.open_attempt(student_id, paper.id, lock=True)
            if current is None:
                raise
            return current

    def _grade(self, paper_id: int, answers: dict[str, Any], paper=None) -> dict[str, Any]:
        paper = paper or self.repo.grading_paper(paper_id)
        key_row = paper
        key = (key_row.key or {}) if key_row else {}
        questions: dict[str, dict] = {}
        correct_answers: dict[str, Any] = {}
        statement_right = statement_total = 0
        for question in _questions(paper.structure if paper else None):
            entry = key.get(question["id"])
            if not entry:
                continue
            result = question_result(entry, answers.get(question["id"]))
            questions[question["id"]] = {"status": result.status}
            if result.total is not None:
                questions[question["id"]].update(right=result.right, total=result.total)
                statement_right += result.right
                statement_total += result.total
            correct_answers[question["id"]] = entry["correct"]
        return {
            "results": {"questions": questions, "correct_answers": correct_answers,
                        "statement_right": statement_right, "statement_total": statement_total},
            "correct_count": sum(1 for item in questions.values() if item["status"] == "correct"),
            "answer_key_version": key_row.version if key_row else None,
        }

    def _state(self, attempt: PracticeAttempt, now: datetime, row=None) -> PracticeAttemptState:
        row = row or self.repo.paper_structure(attempt.paper_id)
        if row is None:
            raise PracticeNotFound("Không còn đề của lượt luyện này.")
        # Không đảo câu: em thấy đúng thứ tự trong tệp. build_exam_paper chỉ lấy các trường được phép, không có đáp án.
        view = SimpleNamespace(kind=row.kind, source_kind=row.source_kind, shuffle_questions=False,
                               title=attempt.paper_title, structure=row.structure, source_file_id=row.source_file_id)
        result = None
        if attempt.status in FINISHED and attempt.results is not None:
            result = PracticeResult.model_validate(
                {**attempt.results, "correct_count": attempt.correct_count, "question_count": attempt.question_count})
        return PracticeAttemptState(
            attempt_id=attempt.id, paper_id=attempt.paper_id, paper_title=attempt.paper_title, status=attempt.status,
            duration_minutes=attempt.duration_minutes, question_count=attempt.question_count,
            started_at=attempt.started_at, deadline_at=attempt.deadline_at, submitted_at=attempt.submitted_at,
            personal=row.created_by == attempt.student_id,
            late=attempt.status == "submitted" and attempt.submitted_at is not None and attempt.submitted_at > attempt.deadline_at + LATE_AFTER,
            server_now=_server_now(), answers=attempt.answers, answers_version=attempt.answers_version,
            paper=StudentPaper.model_validate(build_exam_paper(view, None, 0)), result=result,
        )


def _question_identity(paper, question: dict) -> str:
    content = question.get("content")
    fields = {k: v for k, v in question.items() if k not in ("id", "number")}
    encoded = json.dumps(fields, ensure_ascii=False, sort_keys=True)
    if not content or not content.get("stem"):
        return f"source:{paper.source_file_id or paper.id}:{question['id']}:{encoded}"
    if '"kind": "image"' in encoded:
        return f"image:{paper.source_file_id}:{encoded}"
    return encoded


def _require_open(attempt: PracticeAttempt) -> None:
    if attempt.status != "in_progress":
        raise PracticeAttemptClosed("Lượt luyện đã kết thúc.", attempt.status)
