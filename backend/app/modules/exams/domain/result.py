"""Kết quả một kỳ thi của một học sinh, quy về thang 10.

Bảng điểm lớp, báo cáo và hồ sơ học sinh cùng gọi hàm ở đây, nên điểm trung bình của một em giống nhau ở mọi màn.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Literal, NamedTuple

# scored: đã nộp và có điểm; ungraded: đã nộp nhưng chưa có điểm; in_progress: đang làm;
# open: chưa làm nhưng kỳ thi chưa đóng; missing: kỳ thi đã đóng mà không vào làm.
ResultStatus = Literal["scored", "ungraded", "in_progress", "open", "missing"]

MISSED_SCORE = Decimal(0)


class ExamResult(NamedTuple):
    status: ResultStatus
    score: Decimal | None  # Thang 10. None thì không đưa vào điểm trung bình.


def on_ten_scale(score: Decimal, max_score: Decimal) -> Decimal:
    return score * 10 / max_score


def exam_result(
    *, attempt_status: str | None, submitted_at: datetime | None, score: Decimal | None, max_score: Decimal | None,
    closes_at: datetime, must_take: bool, now: datetime,
) -> ExamResult:
    """`attempt_status` là None khi em chưa vào làm lượt nào.

    Bỏ thi tính 0 điểm, trừ khi lúc mở đề em không còn học ở trung tâm (`must_take` là False).
    """
    if attempt_status is None:
        if now < closes_at:
            return ExamResult("open", None)
        return ExamResult("missing", MISSED_SCORE if must_take else None)
    if attempt_status == "in_progress" or submitted_at is None:
        return ExamResult("in_progress", None)
    if score is None or not max_score or max_score <= 0:
        return ExamResult("ungraded", None)
    return ExamResult("scored", on_ten_scale(score, max_score))
