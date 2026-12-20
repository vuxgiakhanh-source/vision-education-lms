from collections import defaultdict
from decimal import Decimal
from statistics import mean

from app.core import clock

from .repository import LeaderboardRepository
from .schemas import Choice, Leaderboard, RankingRow


class LeaderboardService:
    def __init__(self, repository: LeaderboardRepository):
        self.repository = repository

    def read(self, student_id: int, class_id: int | None, exam_id: int | None) -> Leaderboard:
        visible = self.repository.eligible(student_id, clock.center_local_now())
        classes = {row.class_id: row.class_name for row in visible}
        if class_id is None:
            class_id = next(iter(classes), None)
        exams = {row.id: row.title for row in visible if row.class_id == class_id}
        keys = list(exams) if exam_id is None else [exam_id] if exam_id in exams else []
        scores = defaultdict(list)
        times = defaultdict(list)
        if class_id in classes and keys:
            for row in self.repository.results(class_id, keys):
                scores[row.student_id].append(row.score * 10 / row.max_score)
                duration = min(row.submitted_at, row.deadline_at) - row.started_at
                times[row.student_id].append(max(0, duration.total_seconds()))

        order = sorted(
            ((uid, mean(scores[uid]).quantize(Decimal("0.01")), round(mean(times[uid]))) for uid in scores),
            key=lambda row: (-row[1], row[2], row[0]),
        )
        rows = []
        previous = None
        for index, (uid, score, seconds) in enumerate(order, start=1):
            key = score, seconds
            rank = rows[-1].rank if key == previous else index
            rows.append(RankingRow(rank=rank, score=float(score), seconds=seconds, is_self=uid == student_id))
            previous = key
        return Leaderboard(
            classes=[Choice(id=key, name=value) for key, value in classes.items()],
            exams=[Choice(id=key, name=value) for key, value in exams.items()],
            class_id=class_id if class_id in classes else None,
            exam_id=exam_id if exam_id in exams else None,
            rows=rows,
        )
