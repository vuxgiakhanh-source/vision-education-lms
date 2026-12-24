"""Tự luyện trên đề của cô và đề riêng của học sinh.

Mỗi yêu cầu vào một lượt đều tìm lượt của chính em, chốt nếu đã hết giờ rồi kiểm lại đề còn mở cho em luyện.
Tiến trình quét nền cũng chốt các lượt quá hạn. Đề thôi mở thì hủy lượt đang làm và từ chối ngay.
Yêu cầu học sinh dùng UPDATE có điều kiện theo trạng thái và phiên bản. Quét nền giữ khóa từng lượt đến khi ghi xong.
"""

import json
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from typing import Any

from sqlalchemy.exc import IntegrityError

from app.core import clock
from app.models.practice import (
    PracticeAttempt,
    PracticeCollection,
    PracticeQuestionEvent,
    PracticeRandomSet,
)
from app.modules.exams.domain.answers import validate_answers
from app.modules.exams.domain.deadline import DEFAULT_GRACE_SECONDS
from app.modules.exams.domain.exceptions import InvalidAnswers
from app.modules.exams.domain.grading import question_result
from app.modules.exams.domain.paper_view import build_exam_paper
from app.modules.exams.domain.question_edits import edit_plain_text
from app.modules.exams.source_files.docx_images import (
    docx_image_type,
    paper_image_references,
    read_docx_image,
)
from app.modules.exams.source_files.exceptions import (
    OfficeConversionFailed,
    OfficeConverterUnavailable,
    SourceFileNotFoundError,
    SourceFileReadError,
)
from app.modules.exams.source_files.libreoffice import derived_root
from app.modules.exams.source_files.repository import resolve_owned_file
from app.modules.exams.student.room.schemas import StudentPaper
from app.modules.exams.teacher.exam_bank.service import DEFAULT_CATEGORIES

from .exceptions import (
    PracticeAttemptClosed,
    PracticeKeyConflict,
    PracticeLabelConflict,
    PracticeNotFound,
    PracticePaperClosed,
    PracticeVersionConflict,
)
from .repository import StudentPracticeRepository
from .schemas import (
    BankQuestion,
    CollectionRequest,
    EditAnswerKey,
    EditPersonalLabels,
    PendingRandom,
    PersonalPracticePaper,
    PracticeAttemptState,
    PracticeHistoryItem,
    PracticePaper,
    PracticeResult,
    PracticeSaveRequest,
    PracticeSaveResponse,
    PracticeSubmitRequest,
    QuestionAction,
    QuestionSummary,
    RandomDraw,
    RandomReview,
    SavedCollection,
    StudentPracticePapers,
)

GRACE = timedelta(seconds=DEFAULT_GRACE_SECONDS)
# Vẫn nhận bài trong cả GRACE, nhưng chỉ ghi "Nộp muộn" khi trễ quá LATE_AFTER để bài tự nộp lúc hết giờ (có độ trễ mạng) không bị tính muộn.
LATE_AFTER = timedelta(seconds=5)
FINISHED = ("submitted", "auto_submitted")


def count_questions(structure: Any) -> int:
    sections = structure.get("sections") if isinstance(structure, dict) else None
    return sum(len(section.get("questions") or []) for section in sections or [])


def _check_key(question: dict, answer: Any) -> None:
    """Đáp án em nhập phải đúng dạng câu: một phương án có trong câu, đủ các ý đúng/sai, hoặc chữ ngắn."""
    kind = question["type"]
    if kind == "true_false":
        valid = (isinstance(answer, dict) and set(answer) == set(question["statements"])
                 and all(isinstance(value, bool) for value in answer.values()))
    elif kind == "multiple_choice":
        valid = isinstance(answer, str) and answer in question["options"]
    else:
        valid = isinstance(answer, str) and 0 < len(answer.strip()) <= 50
    if not valid:
        raise InvalidAnswers("Hãy nhập đủ đáp án cho câu này.")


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

    def sweep_expired_batch(self, limit: int) -> tuple[int, set[int]]:
        with self.db.begin():
            attempts = self.repo.lock_expired_attempts(clock.center_local_now() - GRACE, limit)
            if not attempts:
                return 0, set()
            papers = self.repo.grading_papers({attempt.paper_id for attempt in attempts})
            students = {attempt.student_id for attempt in attempts}
            for attempt in attempts:
                values = self._grade(attempt.paper_id, attempt.answers, papers[attempt.paper_id])
                attempt.status = "auto_submitted"
                attempt.open_key = None
                attempt.submitted_at = attempt.deadline_at
                for field, value in values.items():
                    setattr(attempt, field, value)
        return len(attempts), students

    def history(self, student_id: int, days_back: int = 30) -> list[PracticeHistoryItem]:
        now = clock.center_local_now()
        self._settle_expired(student_id, now)
        grade = self.repo.grade(student_id)
        if grade is None:
            return []
        return self._history({student_id}, grade, now, days_back)[student_id]

    def history_group(self, student_ids: set[int]) -> dict[int, list[PracticeHistoryItem]]:
        now = clock.center_local_now()
        histories = {student_id: [] for student_id in student_ids}
        grades = defaultdict(set)
        for student_id, grade, expired in self.repo.students_with_expired_attempts(student_ids, now - GRACE):
            if expired:
                # Preserve lazy settlement if the background worker is unavailable.
                histories.pop(student_id)
            else:
                grades[grade].add(student_id)
        for grade, members in grades.items():
            histories.update(self._history(members, grade, now))
        return histories

    def _history(self, student_ids: set[int], grade: int, now: datetime, days_back: int = 30) -> dict[int, list[PracticeHistoryItem]]:
        since = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days_back - 1)
        histories = {student_id: [] for student_id in student_ids}
        questions_by_paper = {}
        for attempt, visibility, creator in self.repo.history(student_ids, grade, since, now):
            questions = attempt.results["questions"]
            checked = sum(item["status"] != "blank" for item in questions.values())
            pending = 0
            if len(questions) < attempt.question_count:
                if attempt.paper_id not in questions_by_paper:
                    paper = self.repo.paper_structure(attempt.paper_id)
                    questions_by_paper[attempt.paper_id] = _questions(paper.structure)
                for question in questions_by_paper[attempt.paper_id]:
                    key = question["id"]
                    answer = attempt.answers.get(key)
                    if key not in questions and (answer.strip() if isinstance(answer, str) else answer):
                        pending += 1
            elapsed = min(attempt.submitted_at, attempt.deadline_at) - attempt.started_at
            histories[attempt.student_id].append(PracticeHistoryItem(
                attempt_id=attempt.id, paper_id=attempt.paper_id, paper_title=attempt.paper_title,
                available=visibility == "bank" or attempt.student_id != creator, submitted_at=attempt.submitted_at, days_ago=(now.date() - attempt.submitted_at.date()).days,
                seconds=max(0, int(elapsed.total_seconds())), correct=attempt.correct_count, checked=checked, gradable=len(questions),
                practiced=min(attempt.question_count, checked + pending), question_count=attempt.question_count,
            ))
        for group in self.repo.random_history(student_ids, since, now):
            histories[group.student_id].append(PracticeHistoryItem(
                random_id=group.id, attempt_id=None, paper_id=None, paper_title=group.title,
                submitted_at=group.submitted_at, available=True, days_ago=(now.date() - group.submitted_at.date()).days,
                seconds=max(0, int((group.submitted_at - group.started_at).total_seconds())),
                correct=group.correct, checked=group.checked, gradable=group.checked, practiced=group.question_count,
                question_count=group.question_count,
            ))
        for items in histories.values():
            items.sort(key=lambda item: (item.submitted_at, item.random_id or item.attempt_id), reverse=True)
        return histories

    def random_review(self, student_id, set_id):
        group = self.repo.completed_set(student_id, set_id)
        grade = self.repo.grade(student_id)
        if group is None or grade is None:
            raise PracticeNotFound("Không tìm thấy bộ đề đã luyện.")
        keys = [key for _, _, key in group.answer_keys]
        events = {event.client_key: event for event in self.repo.review_events(student_id, keys)}
        papers = self.repo.review_papers({pid for pid, _, _ in group.answer_keys}, grade, clock.center_local_now(), student_id)
        questions = {(paper.id, q["id"]): (paper, q) for paper in papers for q in _questions(paper.structure)}
        rows = []
        for pid, qid, key in group.answer_keys:
            event = events.get(key)
            if (pid, qid) not in questions or event is None:
                rows.append(RandomReview(item=None, result=None))
                continue
            paper, question = questions[pid, qid]
            item = BankQuestion(paper_id=pid, question=question, title=f"{paper.title} · Câu {question['number']}",
                                kind=paper.kind, grade=grade, owner="student" if paper.created_by == student_id else "teacher")
            result = {name: event.data[name] for name in ("answer", "correct", "status", "right", "total")
                      if name in event.data}
            rows.append(RandomReview(item=item, result=result))
        return rows

    def summary(self, student_id: int, days_back: int = 30):
        # Retain counts only for unavailable questions. Never restore a revoked source or answer.
        archived = QuestionSummary()
        items = self.bank(student_id, archived=archived, days_back=days_back)
        return [item for item in [*items, archived] if item.checks or item.singles]

    def question_bank(self, student_id: int):
        nodes = []
        questions = self.bank(student_id, knowledge=nodes)
        return {"nodes": nodes, "questions": questions}

    def bank(self, student_id: int, *, knowledge: list | None = None, archived: QuestionSummary | None = None, days_back: int = 30) -> list[BankQuestion]:
        now = clock.center_local_now()
        self._settle_expired(student_id, now)
        grade = self.repo.grade(student_id)
        if grade is None:
            return []
        entries = {}
        by_position = {}
        papers = self.repo.bank_papers(student_id, grade, now)
        nodes = self.repo.knowledge_nodes()
        if knowledge is not None:
            knowledge.extend(nodes)
        catalog = {node["id"]: node for node in nodes}
        for paper in papers:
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
                    tags = (paper.question_classification or {}).get(question["id"], {})
                    lesson = catalog.get(tags.get("knowledge_id")) or {}
                    chapter = catalog.get(lesson.get("parent") or tags.get("chapter_id")) or {}
                    if chapter.get("parent") not in ("10", "11", "12") or chapter.get("kind") != "folder":
                        chapter, lesson = {}, {}
                    exercise_type = catalog.get(tags.get("type_id")) or {}
                    if exercise_type.get("parent") != lesson.get("id") or exercise_type.get("kind") != "type":
                        exercise_type = {}
                    entries[key] = BankQuestion(
                        paper_id=paper.id, title=text.strip() or f"{paper.title} · Câu {question['number']}",
                        grade=int(chapter["parent"]) if chapter else labels.get("grade", grade), owner=owner, kind=paper.kind, question=question,
                        chapter=chapter.get("name") or labels.get("chapter", "").strip(),
                        lesson=lesson.get("name", ""), shared_classification=bool(chapter),
                        exercise_type=exercise_type.get("name", ""),
                        topic=(paper.question_topics or {}).get(question["id"], labels.get("topic", "").strip()),
                        difficulty=(paper.question_difficulties or {}).get(question["id"]),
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
                if archived is not None and event.action == "answer":
                    days = (now.date() - event.created_at.date()).days
                    if 0 <= days < days_back:
                        status = event.data.get("status")
                        archived.singles.append((event.created_at.date().isoformat(), days, status == "correct" if status else None))
                continue
            if event.action == "remove":
                hidden.add((item.paper_id, item.question.id))
            elif event.action == "tag" and not item.shared_classification:
                item.chapter, item.topic = event.data["chapter"], event.data["topic"]
            elif event.action == "answer":
                status = event.data.get("status")
                outcomes.append((event.created_at, item, status))
                days = (now.date() - event.created_at.date()).days
                if 0 <= days < days_back:
                    item.singles.append((event.created_at.date().isoformat(), days, status == "correct" if status else None))
        for at, item, status in sorted(outcomes, key=lambda outcome: outcome[0]):
            if status:
                item.status = "correct" if status == "correct" else "incorrect"
                days = (now.date() - at.date()).days
                if 0 <= days < days_back:
                    item.checks.append((days, status == "correct"))
            elif item.status == "unattempted":
                item.status = "pending"
        visible = []
        for item in entries.values():
            if (item.paper_id, item.question.id) not in hidden:
                visible.append(item)
            elif archived is not None:
                archived.singles.extend(item.singles)
        return visible

    def bank_source(self, student_id: int, paper_id: int):
        grade = self.repo.grade(student_id)
        paper = self.repo.paper_structure(paper_id)
        if grade is None or not paper or (
            paper.created_by != student_id and not self.repo.is_open(student_id, paper_id, grade, clock.center_local_now())
        ):
            raise PracticeNotFound("Câu hỏi không còn khả dụng.")
        return paper

    @staticmethod
    def _pending(group):
        if not group or not group.draw:
            return None
        return PendingRandom(collection_id=group.collection_id, key=group.client_key, title=group.title, questions=group.draw["items"],
                             answered=len(group.answer_keys), correct=group.correct, checked=group.checked,
                             elapsed=group.draw["elapsed"])

    def pending_draw(self, student_id):
        return self._pending(self.repo.pending_draw(student_id))

    def save_collection(self, student_id, request: CollectionRequest):
        title = request.title.strip()
        if not title or len(set(request.questions)) != len(request.questions):
            raise InvalidAnswers("Nhập tên đề và chọn mỗi câu một lần.")
        # bank() may commit expired attempts. Finish it before taking the student lock.
        bank = {(item.paper_id, item.question.id): item for item in self.bank(student_id)}
        self.repo.lock_student(student_id)
        existing = self.repo.collection(student_id, request.id)
        pairs = [list(pair) for pair in request.questions]
        if existing:
            if existing.removed or existing.title != title or existing.questions != pairs:
                raise InvalidAnswers("Mã yêu cầu đã được dùng cho đề khác.")
            return
        if not set(request.questions).issubset(bank):
            raise InvalidAnswers("Có câu đã rời ngân hàng. Hãy chọn lại.")
        self.db.add(PracticeCollection(
            student_id=student_id, id=str(request.id), title=title, questions=pairs,
            grade=max(bank[pair].grade for pair in request.questions), created_at=clock.center_local_now(),
        ))
        self.db.commit()

    def replace_collection(self, student_id, key, request: CollectionRequest):
        """Lát 3.5: bản sửa là đề ghép mới; bản cũ ẩn khỏi kho nhưng các lần đã luyện vẫn trong lịch sử.

        Lượt đang làm dở trên bản cũ không bị hủy (đề lưu kèm danh sách câu riêng).
        """
        title = request.title.strip()
        if not title or len(set(request.questions)) != len(request.questions):
            raise InvalidAnswers("Nhập tên đề và chọn mỗi câu một lần.")
        if str(request.id) == str(key):
            raise InvalidAnswers("Bản sửa cần mã yêu cầu mới.")
        bank = {(item.paper_id, item.question.id): item for item in self.bank(student_id)}
        self.repo.lock_student(student_id)
        old = self.repo.collection(student_id, key)
        if not old:
            raise PracticeNotFound("Không tìm thấy đề ghép.")
        pairs = [list(pair) for pair in request.questions]
        new = self.repo.collection(student_id, request.id)
        if new:
            if old.removed and not new.removed and new.title == title and new.questions == pairs:
                self.db.rollback()
                return  # Gửi lại đúng yêu cầu vừa lưu.
            raise InvalidAnswers("Mã yêu cầu đã được dùng cho đề khác.")
        if old.removed:
            raise PracticeNotFound("Đề ghép đã bị xóa.")
        if not set(request.questions).issubset(bank):
            raise InvalidAnswers("Có câu đã rời ngân hàng. Hãy chọn lại.")
        self.db.add(PracticeCollection(
            student_id=student_id, id=str(request.id), title=title, questions=pairs,
            grade=max(bank[pair].grade for pair in request.questions), created_at=clock.center_local_now(),
        ))
        old.removed = True
        self.db.commit()

    def remove_collection(self, student_id, key):
        current = self.repo.pending_draw(student_id, lock=True)
        collection = self.repo.collection(student_id, key)
        if not collection:
            raise PracticeNotFound("Không tìm thấy đề ghép.")
        collection.removed = True
        if current and current.collection_id == str(key):
            current.draw = {}
        self.db.commit()

    def start_draw(self, student_id, request: RandomDraw):
        current = self.repo.pending_draw(student_id, lock=True)
        if current is not None and not current.draw:
            current = None
        key = str(request.key)
        collection_id = str(request.collection_id) if request.collection_id else None
        pairs = [list(pair) for pair in request.questions]
        collection = self.repo.collection(student_id, collection_id) if collection_id else None
        if collection_id and (not collection or collection.removed or collection.questions != pairs):
            raise InvalidAnswers("Đề ghép đã thay đổi hoặc đã bị xóa.")
        if current and current.client_key == key:
            if current.collection_id != collection_id or current.draw["items"] != pairs:
                raise InvalidAnswers("Mã lượt luyện đã được dùng cho bộ câu khác.")
            return self._pending(current)
        if (current.client_key if current else None) != (str(request.replace_key) if request.replace_key else None):
            raise InvalidAnswers("Lượt luyện đã thay đổi. Hãy mở lại Luyện ngẫu nhiên.")
        if self.repo.lock_random_set(student_id, key):
            raise InvalidAnswers("Lượt luyện này đã kết thúc.")
        now = clock.center_local_now().replace(microsecond=0)
        grade = self.repo.grade(student_id)
        requested = set(request.questions)
        papers = self.repo.review_papers({pid for pid, _ in requested}, grade, now, student_id) if grade else []
        allowed = {(paper.id, q["id"]) for paper in papers for q in _questions(paper.structure)}
        if len(requested) != len(request.questions) or not requested.issubset(allowed):
            raise InvalidAnswers("Câu hỏi bị trùng hoặc không còn khả dụng.")
        if current:
            current.draw = {}  # Superseded. Old clients without a saved draw use SQL NULL.
            current.collection_id = None
        title = " · ".join(filter(None, ("Luyện ngẫu nhiên", request.topic.strip(), request.difficulty)))
        group = PracticeRandomSet(student_id=student_id, client_key=key, collection_id=collection_id,
                                  title=collection.title if collection else title,
                                  question_count=len(request.questions), started_at=now,
                                  draw={"items": request.questions, "elapsed": 0}, answer_keys=[], checked=0, correct=0)
        self.db.add(group)
        result = self._pending(group)
        self.db.commit()
        return result

    def _record_random(self, student_id, event, progress):
        key = str(progress.key)
        group = self.repo.lock_random_set(student_id, key)
        if progress.index == 0 and group is None:
            title = " · ".join(filter(None, ("Luyện ngẫu nhiên", progress.topic.strip(), progress.difficulty)))
            group = PracticeRandomSet(
                student_id=student_id, client_key=key, title=title, question_count=progress.total,
                started_at=event.created_at - timedelta(seconds=progress.elapsed), answer_keys=[], checked=0, correct=0,
            )
            self.db.add(group)
        else:
            if group is None or group.draw == {} or group.question_count != progress.total:
                raise InvalidAnswers("Không tìm thấy lượt luyện phù hợp.")
            if progress.index < len(group.answer_keys) and group.answer_keys[progress.index] == [
                event.paper_id, event.question_id, event.client_key
            ]:
                # A concurrent retry already committed this answer. The event's unique key handles replay.
                return
            if group.submitted_at or progress.index != len(group.answer_keys):
                raise InvalidAnswers("Thứ tự câu hỏi không hợp lệ.")
        if group.draw is not None:
            if group.draw["items"][progress.index] != [event.paper_id, event.question_id]:
                raise InvalidAnswers("Câu hỏi không khớp với bộ đã tạo.")
            elapsed = max(group.draw["elapsed"], progress.elapsed)
            group.draw = {**group.draw, "elapsed": elapsed}
            group.started_at = event.created_at - timedelta(seconds=elapsed)
        if any(pid == event.paper_id and qid == event.question_id for pid, qid, _ in group.answer_keys):
            raise InvalidAnswers("Câu này đã có trong bộ đề.")
        group.answer_keys = [*group.answer_keys, [event.paper_id, event.question_id, event.client_key]]
        group.checked += int(bool(event.data.get("status")))
        group.correct += int(event.data.get("status") == "correct")
        if len(group.answer_keys) == group.question_count:
            group.submitted_at = event.created_at
            group.draw = None

    def question_action(self, student_id: int, paper_id: int, qid: str, request: QuestionAction) -> dict:
        paper = self.bank_source(student_id, paper_id)
        question = next((q for q in _questions(paper.structure) if q["id"] == qid), None)
        if question is None:
            raise PracticeNotFound("Không tìm thấy câu hỏi.")
        progress = request.random_set
        if progress and request.action != "answer":
            raise InvalidAnswers("Chỉ ghi tiến độ khi trả lời câu hỏi.")
        client_key = str(request.client_key)
        def replay(previous):
            if (previous.paper_id, previous.question_id, previous.action) != (paper_id, qid, request.action):
                raise InvalidAnswers("Yêu cầu này đã dùng cho thao tác khác.")
            if previous.data.get("random_key") != (str(progress.key) if progress else None) or (
                progress and (previous.data.get("random_index") != progress.index or previous.data.get("answer") != request.answer)
            ):
                raise InvalidAnswers("Yêu cầu đã dùng cho lượt luyện khác.")
            return previous.data

        previous = self.repo.question_event(student_id, client_key)
        if previous:
            return replay(previous)
        data = {}
        if request.action == "tag":
            if (paper.question_classification or {}).get(qid):
                raise InvalidAnswers("Câu này đã được phân loại theo cây kiến thức chung.")
            data = {"chapter": request.chapter.strip(), "topic": request.topic.strip()}
            if data["topic"] and not data["chapter"]:
                raise InvalidAnswers("Hãy chọn chương cho dạng bài.")
        elif request.action == "key":
            data = self._supply_key(student_id, paper_id, question, request.answer)
        elif request.action == "answer":
            answer = request.answer
            if not (answer.strip() if isinstance(answer, str) else answer):
                raise InvalidAnswers("Hãy nhập đáp án.")
            if question["type"] == "true_false":
                statements = question.get("statements") or "abcd"
                if not isinstance(answer, dict) or any(not isinstance(answer.get(k), bool) for k in statements):
                    raise InvalidAnswers("Hãy chọn đúng hoặc sai cho từng ý trước khi kiểm tra.")
            elif not isinstance(answer, str) or (
                question["type"] == "multiple_choice" and answer not in (question.get("options") or "ABCD")
            ):
                raise InvalidAnswers("Đáp án không đúng định dạng.")
            validate_answers({qid: answer})
            key = self.repo.answer_key(paper_id)
            entry = key.key.get(qid) if key else None
            data = {"answer": answer}
            if entry:
                result = question_result(entry, answer)
                if result.status == "blank":
                    raise InvalidAnswers("Đáp án không đúng định dạng.")
                data.update(status=result.status, right=result.right, total=result.total, correct=entry["correct"])
        event = PracticeQuestionEvent(
            student_id=student_id, paper_id=paper_id, question_id=qid, action=request.action,
            client_key=client_key, created_at=clock.center_local_now().replace(microsecond=0), data=data,
        )
        if progress:
            data["random_key"] = str(progress.key)
            data["random_index"] = progress.index
            self._record_random(student_id, event, progress)
        self.db.add(event)
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            previous = self.repo.question_event(student_id, client_key)
            if previous is None:
                if progress:
                    raise InvalidAnswers("Lượt luyện đã tồn tại.") from None
                raise
            return replay(previous)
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
        _check_key(question, answer)
        entry = {"type": question["type"], "correct": answer}
        key.key = {**key.key, qid: entry}
        key.version += 1
        self.db.flush()
        attempt = self.repo.latest_finished(student_id, paper_id)
        if attempt is not None:
            self._regrade(paper_id, attempt)
        return self._recheck_single(student_id, paper_id, qid, entry)

    def edit_key(self, student_id: int, paper_id: int, qid: str, change: EditAnswerKey) -> dict:
        """Em sửa đáp án đề mình tự tải lên (đáp án trong tệp có thể sai). Chấm lại mọi lượt đã nộp của em trên đề này."""
        with self.db.begin():
            key = self.repo.personal_key_for_update(student_id, paper_id)
            paper = self.repo.grading_paper(paper_id) if key is not None else None
            question = next((q for q in _questions(paper.structure if paper else None) if q["id"] == qid), None)
            if key is None or question is None:
                raise PracticeNotFound("Không tìm thấy câu hỏi trong đề của em.")
            _check_key(question, change.answer)
            current = (key.key.get(qid) or {}).get("correct")
            if current == change.answer:
                return {"correct": current}  # Gửi lại đúng yêu cầu vừa lưu.
            if current != change.previous:
                raise PracticeKeyConflict("Đáp án câu này vừa đổi ở nơi khác. Tải lại trang để xem bản mới.")
            entry = {"type": question["type"], "correct": change.answer}
            key.key = {**key.key, qid: entry}
            key.version += 1
            self.db.flush()
            for attempt in self.repo.finished_attempts(student_id, paper_id):
                self._regrade(paper_id, attempt)
            return self._recheck_single(student_id, paper_id, qid, entry)

    def _regrade(self, paper_id: int, attempt) -> None:
        values = self._grade(paper_id, attempt.answers)
        attempt.results = values["results"]
        attempt.correct_count = values["correct_count"]
        attempt.answer_key_version = values["answer_key_version"]

    def _recheck_single(self, student_id: int, paper_id: int, qid: str, entry: dict) -> dict:
        """Lần luyện câu gần nhất trong Ngân hàng câu hỏi đối chiếu theo đáp án mới."""
        single = self.repo.latest_single(student_id, paper_id, qid)
        if single is None:
            return {"correct": entry["correct"]}
        result = question_result(entry, single.data["answer"])
        single.data = {**single.data, "status": result.status, "right": result.right,
                       "total": result.total, "correct": entry["correct"]}
        return single.data

    def remove_paper(self, student_id: int, paper_id: int) -> None:
        self._settle_expired(student_id, clock.center_local_now())
        if not self.repo.remove_paper(student_id, paper_id):
            raise PracticeNotFound("Không tìm thấy đề của em.")
        self.repo.cancel_open(student_id, paper_id)
        self.db.commit()

    def categories(self) -> list[str]:
        _, categories = self.repo.import_catalog()
        return list(categories if categories is not None else DEFAULT_CATEGORIES)

    def edit_labels(self, student_id: int, paper_id: int, change: EditPersonalLabels) -> None:
        """Lát 3.4: em sửa Khối và Loại đề của đề mình đã lưu. Không đụng đề của người khác."""
        def clean(labels):
            values = labels.model_dump(exclude_none=True) if labels else {}
            return values or None
        wanted = clean(change.labels)
        names = self.categories()
        with self.db.begin():
            paper = self.repo.lock_own_paper(student_id, paper_id)
            if paper is None:
                raise PracticeNotFound("Không tìm thấy đề của em.")
            current = paper.bank_labels or None
            if current == wanted:
                return  # Gửi lại đúng yêu cầu vừa lưu.
            if current != clean(change.previous):
                raise PracticeLabelConflict("Nhãn đề đã thay đổi. Đóng và mở lại để xem bản mới.")
            if wanted and wanted.get("category") and wanted["category"] not in names:
                raise PracticeLabelConflict("Loại đề không còn trong danh sách. Hãy chọn loại khác.")
            paper.bank_labels = wanted

    def libraries(self, student_ids: set[int], *, skip_expired: bool = True) -> dict[int, StudentPracticePapers]:
        now = clock.center_local_now()
        # Withdrawn students need an explicit empty snapshot. Only an expired
        # attempt should send the client down the individual settlement path.
        libraries = {uid: StudentPracticePapers(grade=None, papers=[]) for uid in student_ids}
        grades = {}
        for student_id, grade, expired in self.repo.students_with_expired_attempts(student_ids, now - GRACE):
            if skip_expired and expired:
                libraries.pop(student_id)
            else:
                grades[student_id] = grade
        if not grades:
            return libraries

        members = set(grades)
        statuses = defaultdict(dict)
        for student_id, paper_id, status in self.repo.paper_statuses(members):
            if status == "in_progress":
                statuses[student_id][paper_id] = "in-progress"
            else:
                statuses[student_id].setdefault(paper_id, "attempted")

        labels = defaultdict(dict)
        for student_id, paper_id, qid, data, shared in self.repo.chapter_labels(members):
            if not (shared or {}).get(qid):
                labels[student_id].setdefault(paper_id, {})[qid] = data["chapter"]

        personal = defaultdict(list)
        for owner, paper_id, title, kind, structure, bank_labels in self.repo.personal_papers(members):
            personal[owner].append(PersonalPracticePaper(
                grade=(bank_labels or {}).get("grade"), category=(bank_labels or {}).get("category"),
                id=paper_id, title=title, kind=kind, question_count=count_questions(structure),
                duration_minutes=None, status="unattempted",
            ))

        collections = defaultdict(list)
        states = {}
        for uid, key, submitted in self.repo.collection_statuses(members):
            states.setdefault((uid, key), "attempted" if submitted else "in-progress")
        for row in self.repo.collections(members):
            collections[row.student_id].append(SavedCollection(
                id=row.id, title=row.title, grade=row.grade, questions=row.questions,
                status=states.get((row.student_id, row.id), "unattempted"),
            ))

        assigned = defaultdict(dict)
        for row in self.repo.assigned_papers(members, now):
            uid, pid, title, kind, structure, minutes, practice_grade, tags, bank_labels, visibility = row
            # Private assignments have their own content grade. Bank labels never grant access.
            content_grade = (bank_labels or {}).get("grade") if visibility == "bank" else practice_grade
            assigned[uid].setdefault(pid, PracticePaper(
                id=pid, title=title, kind=kind, question_count=count_questions(structure),
                duration_minutes=minutes, status="unattempted", grade=content_grade, chapters=tags or [],
                category=(bank_labels or {}).get("category"),
            ))
        by_grade = {}
        for student_id, grade in grades.items():
            if grade not in by_grade:
                by_grade[grade] = [
                    PracticePaper(id=paper_id, title=title, kind=kind, question_count=count_questions(structure),
                                  duration_minutes=duration, status="unattempted",
                                  grade=(bank_labels or {}).get("grade"), category=(bank_labels or {}).get("category"))
                    for paper_id, title, kind, structure, duration, bank_labels in self.repo.teacher_papers(grade, now)
                ]
            papers = []
            shared = [paper for paper in by_grade[grade] if paper.id not in assigned[student_id]]
            for paper in [*assigned[student_id].values(), *shared, *personal.get(student_id, ())]:
                status = statuses[student_id].get(paper.id, "unattempted")
                chapters = sorted({name for name in labels[student_id].get(paper.id, {}).values() if name})
                chapters = list(dict.fromkeys([*paper.chapters, *chapters]))
                papers.append(paper.model_copy(update={"status": status, "chapters": chapters})
                              if status != "unattempted" or chapters else paper)
            libraries[student_id] = StudentPracticePapers(grade=grade, papers=papers, collections=collections[student_id])
        return libraries

    def papers(self, student_id: int) -> StudentPracticePapers:
        self._settle_expired(student_id, clock.center_local_now())
        libraries = self.libraries({student_id}, skip_expired=False)
        return libraries.get(student_id) or StudentPracticePapers(grade=None, papers=[])

    # ----- lượt luyện -----
    def start(self, student_id: int, paper_id: int, duration: int | None = None) -> PracticeAttemptState:
        """Mở lượt mới, hoặc trả lượt đang làm của đề này (bấm Bắt đầu lặp hay hai tab vẫn chỉ một lượt)."""
        now = clock.center_local_now()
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
            minutes = paper.duration or duration
            if not minutes:
                raise InvalidAnswers("Hãy chọn thời lượng luyện tập.")
            current = self._create(student_id, paper, now, minutes)
        state = self._state(current, now)
        self.db.commit()
        return state

    def visible_states(self, pairs: set[tuple[int, int]]):
        now = clock.center_local_now()
        states = {}
        papers = {}
        for row in self.repo.visible_attempts(pairs, now):
            attempt = row[0]
            # Chốt hết giờ hoặc xử lý đề đóng trong giao dịch riêng của từng em.
            if attempt.status in FINISHED or (
                attempt.status == "in_progress" and now <= attempt.deadline_at + GRACE
            ):
                key = attempt.paper_id, attempt.paper_title
                if key not in papers:
                    papers[key] = self._student_paper(attempt, row)
                states[attempt.student_id, attempt.id] = self._state(attempt, now, row, papers[key])
        return states

    def get(self, student_id: int, attempt_id: int) -> PracticeAttemptState:
        now = clock.center_local_now()
        attempt = self._load(student_id, attempt_id, now)
        state = self._state(attempt, now)
        self.db.commit()
        return state

    def save(self, student_id: int, attempt_id: int, request: PracticeSaveRequest) -> PracticeSaveResponse:
        validate_answers(request.answers)
        now = clock.center_local_now()
        attempt = self._load(student_id, attempt_id, now)
        _require_open(attempt)
        if self.repo.save_answers(attempt.id, student_id, request.version, request.answers, now - GRACE) == 1:
            deadline = attempt.deadline_at
            self.db.commit()
            return PracticeSaveResponse(answers_version=request.version + 1, deadline_at=deadline, server_now=clock.center_local_now())
        attempt = self._settle(self.repo.attempt(attempt_id, student_id, lock=True), now)
        self.db.commit()
        _require_open(attempt)
        # Phản hồi lần lưu trước bị mất, máy gửi lại đúng nội dung: coi như đã lưu.
        if attempt.answers_version == request.version + 1 and attempt.answers == request.answers:
            return PracticeSaveResponse(answers_version=attempt.answers_version, deadline_at=attempt.deadline_at, server_now=clock.center_local_now())
        raise PracticeVersionConflict(attempt.answers, attempt.answers_version)

    def submit(self, student_id: int, attempt_id: int, request: PracticeSubmitRequest) -> PracticeAttemptState:
        """Nộp lại lượt đã nộp trả đúng kết quả cũ, không chấm lại."""
        if request.answers is not None:
            validate_answers(request.answers)
        now = clock.center_local_now()
        attempt = self._load(student_id, attempt_id, now)
        if attempt.status == "in_progress":
            if request.version is not None and request.version != attempt.answers_version:
                raise PracticeVersionConflict(attempt.answers, attempt.answers_version)
            answers = attempt.answers if request.answers is None else request.answers
            paper = self.repo.grading_paper(attempt.paper_id)
            values = dict(status="submitted", submitted_at=now.replace(microsecond=0), answers=answers,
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
        attempt = self._load(student_id, attempt_id, clock.center_local_now())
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
        # Lưu DATETIME theo giây để MySQL không làm tròn lên.
        now = now.replace(microsecond=0)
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

    @staticmethod
    def _student_paper(attempt: PracticeAttempt, row) -> StudentPaper:
        # Không đảo câu: em thấy đúng thứ tự trong tệp. build_exam_paper chỉ lấy các trường được phép, không có đáp án.
        view = SimpleNamespace(kind=row.kind, source_kind=row.source_kind, shuffle_questions=False,
                               title=attempt.paper_title, structure=row.structure, source_file_id=row.source_file_id)
        return StudentPaper.model_validate(build_exam_paper(view, None, 0))

    def _state(self, attempt: PracticeAttempt, now: datetime, row=None, paper: StudentPaper | None = None) -> PracticeAttemptState:
        row = row or self.repo.paper_structure(attempt.paper_id)
        if row is None:
            raise PracticeNotFound("Không còn đề của lượt luyện này.")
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
            server_now=clock.center_local_now(), answers=attempt.answers, answers_version=attempt.answers_version,
            paper=paper or self._student_paper(attempt, row), result=result,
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
