from decimal import ROUND_HALF_UP, Decimal
from itertools import chain

from app.core.clock import center_local_now
from app.modules.exams.domain.result import MISSED_SCORE, on_ten_scale

from ..attention import episode_state
from .repository import StudentResultsRepository
from .schemas import AttemptResult, StudentResults


def rounded(value: Decimal) -> float:
    return float(value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def score_episode(events):
    return score_state(events)[0]


def score_state(events):
    return episode_state((exam_id, rounded(score) >= 7) for _, exam_id, score in sorted(events))


class StudentResultsService:
    def __init__(self, repository: StudentResultsRepository):
        self.repo = repository

    def enrich_directory(self, teacher_id: int, students: list[dict], *, now=None):
        archived = {s["id"]: s["classroom_id"] for s in students
                    if s.get("_archived")}
        events = {}
        missed = self.repo.missed_exams(teacher_id, now or center_local_now())
        scored = chain(self.repo.scores(teacher_id), self.repo.classroom_scores(teacher_id))
        for row, score in chain(((row, MISSED_SCORE) for row in missed),
                                ((row, on_ten_scale(row.score, row.max_score)) for row in scored)):
            if row.student_id in archived:
                if row.class_id != archived[row.student_id]:
                    continue
            elif not row.current_grade:
                continue
            when = row.started_at if hasattr(row, "started_at") else row.opens_at
            key = row.exam_id if hasattr(row, "exam_id") else row.id
            events.setdefault(row.student_id, []).append((when, key, score))
        for student in students:
            history = events.get(student["id"], [])
            total, count = sum(value for _, _, value in history), len(history)
            average = rounded(total / count) if count else None
            episode, recovered = score_state(history)
            score_warning = episode is not None
            attendance = student.get("attendance")
            absence_warning = attendance is not None and attendance.absence_warning
            student.update(average_score=average, score_episode=episode, recovered_score=recovered,
                           score_warning=score_warning,
                           needs_attention=score_warning or absence_warning)
        return students

    def get(self, teacher_id: int, student_id: int) -> StudentResults | None:
        if not self.repo.has_student(student_id):
            return None
        attempts = []
        scores = []
        for row in self.repo.history(teacher_id, student_id):
            valid = row.status != "in_progress" and row.submitted_at is not None
            value = None
            if valid and row.score is not None and row.max_score and row.max_score > 0:
                value = on_ten_scale(row.score, row.max_score)
                if row.latest and row.current_grade:
                    scores.append(value)
            attempts.append(AttemptResult(
                current_grade=row.current_grade, class_id=row.class_id, class_name=row.class_name, grade=row.grade,
                exam_id=row.exam_id, title=row.title, status=row.status, attempt_no=row.attempt_no,
                started_at=row.started_at, submitted_at=row.submitted_at, latest=row.latest,
                score=row.score if valid else None, max_score=row.max_score if valid else None,
                normalized=rounded(value) if value is not None else None,
            ))
        for row in self.repo.missed_exams(teacher_id, center_local_now(), student_id):
            if row.current_grade:
                scores.append(MISSED_SCORE)
            attempts.append(AttemptResult(
                current_grade=row.current_grade, class_id=row.class_id, class_name=row.class_name, grade=row.grade,
                exam_id=row.exam_id, title=row.title, status="missing", attempt_no=0,
                started_at=row.opens_at, submitted_at=None, latest=True, score=None, max_score=None,
                normalized=rounded(MISSED_SCORE),
            ))
        for row in self.repo.classroom_scores(teacher_id, student_id):
            if row.current_grade:
                scores.append(row.score)
            attempts.append(AttemptResult(
                current_grade=row.current_grade, class_id=row.class_id, class_name=row.class_name, grade=row.grade,
                exam_id=row.id, title=row.title, status="submitted", attempt_no=1,
                started_at=row.opens_at, submitted_at=row.submitted_at, latest=True,
                score=row.score, max_score=10, normalized=rounded(row.score),
            ))
        attempts.sort(key=lambda row: row.started_at, reverse=True)
        average = rounded(sum(scores) / len(scores)) if scores else None
        return StudentResults(average=average, highest=rounded(max(scores)) if scores else None,
                              counted=len(scores), needs_attention=score_episode(
                                  (item.started_at, item.exam_id, Decimal(str(item.normalized)))
                                  for item in attempts if item.latest and item.current_grade and item.normalized is not None
                              ) is not None, attempts=attempts)
