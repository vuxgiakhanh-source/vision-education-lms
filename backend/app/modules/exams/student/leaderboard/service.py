from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from statistics import mean

from app.core import clock

from .repository import LeaderboardRepository
from .schemas import Choice, Leaderboard, RankingRow


class LeaderboardService:
    def __init__(self, repository: LeaderboardRepository):
        self.repository = repository

    def read_group(self, student_ids: set[int], class_id: int | None, exam_id: int | None, limit: int) -> dict[int, Leaderboard]:
        visible = defaultdict(list)
        for row in self.repository.eligible(student_ids, clock.center_local_now()):
            visible[row.student_id].append(row)
        orders = {}
        return {uid: self._view(uid, class_id, exam_id, visible[uid], orders, limit) for uid in student_ids}

    def _view(self, student_id, class_id, exam_id, visible, orders, limit) -> Leaderboard:
        classes = {row.class_id: row.class_name for row in visible}
        if class_id is None:
            class_id = next(iter(classes), None)
        exams = {row.id: row.title for row in visible if row.class_id == class_id}
        keys = list(exams) if exam_id is None else [exam_id] if exam_id in exams else []
        group = class_id, tuple(keys)
        if group not in orders:
            order = self._order(class_id, keys) if class_id in classes and keys else []
            orders[group] = self._ranked(order, limit)
        top, positions = orders[group]
        rows = top.copy()
        own = positions.get(student_id)
        if own is not None:
            index, row = own
            own_row = row.model_copy(update={"is_self": True})
            if index < len(rows):
                rows[index] = own_row
            else:
                rows.append(own_row)
        return Leaderboard(
            classes=[Choice(id=key, name=value) for key, value in classes.items()],
            exams=[Choice(id=key, name=value) for key, value in exams.items()],
            class_id=class_id if class_id in classes else None,
            exam_id=exam_id if exam_id in exams else None,
            total_rows=len(positions),
            rows=rows,
        )

    @staticmethod
    def _ranked(order, limit):
        top = []
        positions = {}
        previous = None
        rank = 0
        for index, (uid, score, seconds) in enumerate(order):
            key = score, seconds
            if key != previous:
                rank = index + 1
            row = RankingRow(rank=rank, score=float(score), seconds=seconds, is_self=False)
            positions[uid] = index, row
            if index < limit:
                top.append(row)
            previous = key
        return top, positions

    def _order(self, class_id, keys):
        scores = defaultdict(list)
        times = defaultdict(list)
        for row in self.repository.results(class_id, keys):
            scores[row.student_id].append(row.score * 10 / row.max_score)
            duration = min(row.submitted_at, row.deadline_at) - row.started_at
            times[row.student_id].append(max(0, duration.total_seconds()))
        return sorted(
            ((uid, mean(scores[uid]).quantize(Decimal("0.01"), ROUND_HALF_UP), round(mean(times[uid]))) for uid in scores),
            key=lambda row: (-row[1], row[2], row[0]),
        )
