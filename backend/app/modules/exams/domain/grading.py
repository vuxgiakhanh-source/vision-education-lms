"""Chấm bài. Hàm thuần, dùng Decimal để điểm không lệch do số thực.

Thang mặc định theo đề THPT: trắc nghiệm 0,25 điểm/câu; đúng/sai chấm theo số ý đúng
(1 ý 0,1; 2 ý 0,25; 3 ý 0,5; 4 ý 1,0); trả lời ngắn 0,5 điểm/câu.
Thang cô tự đặt có khóa "total" (định dạng và điều kiện hợp lệ ở domain/scoring.py): điểm câu = điểm phần × trọng số
/ tổng trọng số của phần, cộng chính xác trước khi làm tròn tổng đến 0,01 (9,125 thành 9,13).
Câu đúng/sai: chế độ "thpt" chấm câu 4 ý theo mẫu THPT, câu khác 4 ý chia đều theo ý; "equal" luôn chia đều.
Thang lưu trước khi bỏ bậc tự đặt có thể còn `ladders` cho câu khác 4 ý và trọng số khác nhau: vẫn chấm đúng như đã
lưu để chấm lại không làm đổi điểm bài cũ.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Mapping
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from fractions import Fraction
from typing import Any

DEFAULT_SCORING: dict[str, Any] = {
    "multiple_choice": "0.25",
    "true_false": ["0", "0.1", "0.25", "0.5", "1"],
    "short_answer": "0.5",
}

_NUMBER = re.compile(r"[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)")


@dataclass
class GradeResult:
    score: Decimal
    max_score: Decimal
    per_question: dict[str, Decimal] = field(default_factory=dict)


def _dec(value: Any) -> Decimal:
    try:
        return Decimal(str(value))
    except InvalidOperation as exc:
        raise ValueError(f"Thang điểm không hợp lệ: {value!r}") from exc


def normalize_short(value: str) -> str:
    """Chuẩn hóa đáp số: bỏ khoảng trắng thừa, dấu phẩy thập phân thành dấu chấm, bỏ số 0 thừa ở cuối."""
    text = unicodedata.normalize("NFC", value).strip()
    numeric = text.replace("−", "-")
    if _NUMBER.fullmatch(numeric):
        number = _dec(numeric.replace(",", "."))
        normalized = format(number.normalize(), "f")
        return "0" if normalized in ("-0", "") else normalized
    return " ".join(text.casefold().split())


def short_matches(given: Any, correct: Any) -> bool:
    if not isinstance(given, str) or not given.strip():
        return False
    accepted = correct if isinstance(correct, list) else [correct]
    return normalize_short(given) in {normalize_short(str(c)) for c in accepted}


def _right_statements(given: Any, correct: Mapping[str, bool]) -> int:
    if not isinstance(given, dict):
        return 0
    return sum(1 for k, v in correct.items() if k in given and given[k] is v)


@dataclass(frozen=True)
class QuestionResult:
    """Kết quả một câu khi luyện (không tính điểm). right/total chỉ có ở câu đúng/sai: số ý đúng trên số ý."""

    status: str  # correct | partial | wrong | blank
    right: int | None = None
    total: int | None = None


def question_result(entry: Mapping[str, Any], given: Any) -> QuestionResult:
    """Đối chiếu một câu với khóa {"type", "correct"}. Câu đúng/sai tính theo số ý đúng: đủ ý là correct,
    đúng một phần là partial, không ý nào đúng là wrong, chưa chọn ý nào là blank."""
    kind, correct = entry["type"], entry["correct"]
    if kind == "true_false":
        answered = sum(1 for k in correct if isinstance(given, dict) and isinstance(given.get(k), bool))
        right = _right_statements(given, correct)
        total = len(correct)
        if not answered:
            status = "blank"
        elif right == total:
            status = "correct"
        else:
            status = "partial" if right else "wrong"
        return QuestionResult(status, right, total)
    if not isinstance(given, str) or not given.strip():
        return QuestionResult("blank")
    if kind == "multiple_choice":
        return QuestionResult("correct" if given == correct else "wrong")
    if kind == "short_answer":
        return QuestionResult("correct" if short_matches(given, correct) else "wrong")
    raise ValueError(f"Loại câu không hỗ trợ: {kind!r}")


def _true_false_points(given: Any, correct: Mapping[str, bool], table: list[Any]) -> Decimal:
    return _dec(table[_right_statements(given, correct)]) if isinstance(given, dict) else Decimal(0)


def _true_false_share(given: Any, correct: Mapping[str, bool], rule: Mapping[str, Any] | None) -> Fraction:
    if not rule:
        raise ValueError("Phần có câu đúng/sai chưa chọn cách chấm.")
    right = _right_statements(given, correct)
    if right == 0:
        return Fraction(0)
    if rule["mode"] == "thpt":
        if len(correct) == 4:
            return Fraction(_dec(DEFAULT_SCORING["true_false"][right]))
        ladder = (rule.get("ladders") or {}).get(str(len(correct)))
        if ladder is not None:
            return Fraction(_dec(ladder[right]))
    return Fraction(right, len(correct))


def grade(key: Mapping[str, Any], scoring: Mapping[str, Any], answers: Mapping[str, Any]) -> GradeResult:
    """Chấm `answers` theo `key`. Câu không trả lời được 0 điểm; mã câu lạ trong `answers` bị bỏ qua."""
    if "total" in scoring:
        return _grade_scaled(key, scoring, answers)
    mc_points = _dec(scoring["multiple_choice"])
    tf_table = list(scoring["true_false"])
    short_points = _dec(scoring["short_answer"])

    total = Decimal(0)
    maximum = Decimal(0)
    per_question: dict[str, Decimal] = {}
    for qid, entry in key.items():
        kind, correct = entry["type"], entry["correct"]
        given = answers.get(qid)
        if kind == "multiple_choice":
            maximum += mc_points
            earned = mc_points if isinstance(given, str) and given == correct else Decimal(0)
        elif kind == "true_false":
            if not 1 <= len(correct) < len(tf_table):
                raise ValueError(f"Câu {qid} có số ý đúng/sai vượt thang điểm.")
            maximum += _dec(tf_table[len(correct)])
            earned = _true_false_points(given, correct, tf_table)
        elif kind == "short_answer":
            maximum += short_points
            earned = short_points if short_matches(given, correct) else Decimal(0)
        else:
            raise ValueError(f"Loại câu không hỗ trợ: {kind!r}")
        per_question[qid] = earned
        total += earned
    return GradeResult(score=total, max_score=maximum, per_question=per_question)


def _grade_scaled(key: Mapping[str, Any], scoring: Mapping[str, Any], answers: Mapping[str, Any]) -> GradeResult:
    points: dict[str, tuple[Fraction, Mapping[str, Any]]] = {}  # mã câu -> (điểm câu, phần chứa câu)
    for section in scoring["sections"]:
        weights = {qid: Fraction(_dec(w)) for qid, w in section["weights"].items()}
        weight_sum = sum(weights.values(), Fraction(0))
        section_points = Fraction(_dec(section["points"]))
        for qid, weight in weights.items():
            points[qid] = (section_points * weight / weight_sum, section)

    total = Fraction(0)
    per_question: dict[str, Decimal] = {}
    for qid, entry in key.items():
        if qid not in points:
            raise ValueError(f"Câu {qid} không thuộc phần nào của thang điểm.")
        question_points, section = points[qid]
        kind, correct = entry["type"], entry["correct"]
        given = answers.get(qid)
        if kind == "multiple_choice":
            earned = question_points if isinstance(given, str) and given == correct else Fraction(0)
        elif kind == "true_false":
            earned = question_points * _true_false_share(given, correct, section.get("true_false"))
        elif kind == "short_answer":
            earned = question_points if short_matches(given, correct) else Fraction(0)
        else:
            raise ValueError(f"Loại câu không hỗ trợ: {kind!r}")
        per_question[qid] = Decimal(earned.numerator) / earned.denominator
        total += earned
    # Chỉ làm tròn sau khi cộng hết điểm, kể cả phần chia lẻ vô hạn như 0,11 / 6.
    cents = total * 100
    units, remainder = divmod(cents.numerator, cents.denominator)
    score = Decimal(units + (2 * remainder >= cents.denominator)).scaleb(-2)
    return GradeResult(score=score, max_score=_dec(scoring["total"]), per_question=per_question)
