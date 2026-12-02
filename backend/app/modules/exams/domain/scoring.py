"""Thang điểm cô tự đặt cho một đề: kiểm tra trước khi lưu và gợi ý thang cho đề đang chấm theo thang cũ.

Định dạng (JSON, số ghi dạng chuỗi):
{"total": "10", "sections": [
    {"points": "3", "weights": {"1.1": "1", "1.2": "2"}},
    {"points": "7", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
]}
- Phần theo thứ tự trong đề; `weights` có ĐỦ mã câu của phần. Điểm câu = điểm phần × trọng số / tổng trọng số của phần.
- Phần có câu đúng/sai phải chọn cách chấm. "thpt" dùng bậc riêng theo số ý nếu có, mặc định dùng mẫu THPT cho câu 4 ý.
  "equal" chia đều cho mọi câu. Cách tính ở domain/grading.py.
- Tổng điểm các phần bằng `total`. Thang cũ (không có "total") vẫn chấm như trước, xem domain/grading.py.
"""

from __future__ import annotations

from collections.abc import Mapping
from decimal import Decimal, InvalidOperation
from typing import Any

from app.modules.exams.domain.grading import DEFAULT_SCORING

MAX_TOTAL = Decimal(1000)
MAX_WEIGHT = Decimal(100)
MAX_LADDER_DECIMAL_PLACES = 12


def _decimal(value: Any, *, places: int = 2) -> Decimal | None:
    """Số hữu hạn, với số chữ số thập phân trong giới hạn."""
    try:
        number = Decimal(str(value))
    except InvalidOperation:
        return None
    if not number.is_finite():
        return None
    if number:
        _, digits, exponent = number.as_tuple()
        for digit in reversed(digits):
            if digit:
                break
            exponent += 1
        if exponent < -places:
            return None
    return number


def _text(number: Decimal) -> str:
    return format(number.normalize(), "f")


def _plain(value: Any) -> str:
    return _text(Decimal(str(value)))


def _statement_counts(questions: list[dict[str, Any]]) -> set[int]:
    return {len(q["statements"]) for q in questions if q["type"] == "true_false"}


def _valid_ladder(ladder: Any, count: int) -> bool:
    if not isinstance(ladder, list) or len(ladder) != count + 1:
        return False
    values = [_decimal(value, places=MAX_LADDER_DECIMAL_PLACES) for value in ladder]
    if any(value is None or not 0 <= value <= 1 for value in values):
        return False
    return values[0] == 0 and values[-1] == 1 and all(a <= b for a, b in zip(values, values[1:]))


def scale_problems(structure: Mapping[str, Any], scoring: Mapping[str, Any]) -> list[str]:
    """Các lỗi của thang điểm theo thứ tự đề. Rỗng nghĩa là hợp lệ, được phép lưu."""
    problems: list[str] = []
    total = _decimal(scoring.get("total"))
    if total is None or not 0 < total <= MAX_TOTAL:
        problems.append("Tổng điểm phải lớn hơn 0, tối đa 1000 và có tối đa 2 chữ số thập phân.")
        total = None  # tổng sai thì không so thêm với tổng các phần
    sections = structure.get("sections", [])
    rules = scoring.get("sections") or []
    if len(rules) != len(sections):
        problems.append(f"Thang điểm có {len(rules)} phần nhưng đề có {len(sections)} phần.")
        return problems

    points_sum: Decimal | None = Decimal(0)
    for index, (section, rule) in enumerate(zip(sections, rules), start=1):
        label = f"Phần {index}"
        questions = section.get("questions", [])
        points = _decimal(rule.get("points"))
        if points is None or points < 0:
            problems.append(f"{label}: điểm phần phải từ 0 trở lên và có tối đa 2 chữ số thập phân.")
            points_sum = None
        elif points_sum is not None:
            points_sum += points
        weights = rule.get("weights") or {}
        if set(weights) != {q["id"] for q in questions}:
            problems.append(f"{label}: trọng số phải có đủ và chỉ gồm các câu của phần.")
        for weight in map(_decimal, weights.values()):
            if weight is None or not 0 < weight <= MAX_WEIGHT:
                problems.append(f"{label}: trọng số mỗi câu phải lớn hơn 0, tối đa 100, tối đa 2 chữ số thập phân.")
                break
        counts = _statement_counts(questions)
        true_false = rule.get("true_false")
        if counts and not true_false:
            problems.append(f"{label}: chưa chọn cách chấm câu đúng/sai.")
        elif counts and true_false["mode"] == "thpt":
            ladders = true_false.get("ladders") or {}
            for count in sorted(counts):
                ladder = ladders.get(str(count))
                if ladder is None:
                    continue
                if not _valid_ladder(ladder, count):
                    problems.append(f"{label}: bậc câu đúng/sai {count} ý phải có {count + 1} mức không giảm, từ 0 đến 1, tối đa 12 chữ số thập phân.")
                elif count == 4 and [_plain(value) for value in ladder] != DEFAULT_SCORING["true_false"]:
                    problems.append(f"{label}: câu đúng/sai 4 ý dùng bậc THPT 0 / 0,1 / 0,25 / 0,5 / 1.")

    if total is not None and points_sum is not None and points_sum != total:
        problems.append(f"Tổng điểm các phần là {_text(points_sum)}, phải bằng tổng điểm {_text(total)}.")
    return problems


def clean_scale(structure: Mapping[str, Any], scoring: Mapping[str, Any]) -> dict[str, Any]:
    """Dạng lưu của thang đã hợp lệ: số viết gọn ("1E+1" thành "10", "1.50" thành "1.5"), bỏ cách chấm đúng/sai
    ở phần không có câu đúng/sai."""
    sections: list[dict[str, Any]] = []
    for section, rule in zip(structure.get("sections", []), scoring["sections"]):
        cleaned: dict[str, Any] = {
            "points": _plain(rule["points"]),
            "weights": {qid: _plain(weight) for qid, weight in rule["weights"].items()},
        }
        true_false = rule.get("true_false")
        counts = _statement_counts(section.get("questions", []))
        if true_false and counts:
            mode = true_false["mode"]
            cleaned["true_false"] = {"mode": mode}
            if mode == "thpt":
                ladders = true_false.get("ladders") or {}
                retained = {str(count): [_plain(value) for value in ladders[str(count)]]
                            for count in sorted(counts) if str(count) in ladders}
                if retained:
                    cleaned["true_false"]["ladders"] = retained
        sections.append(cleaned)
    return {"total": _plain(scoring["total"]), "sections": sections}


def suggest_scale(structure: Mapping[str, Any]) -> dict[str, Any]:
    """Đổi thang cũ thành hình thức chỉnh được với cùng điểm tối đa và điểm từng câu."""
    table = [Decimal(v) for v in DEFAULT_SCORING["true_false"]]
    fixed = {kind: Decimal(DEFAULT_SCORING[kind]) for kind in ("multiple_choice", "short_answer")}
    sections: list[dict[str, Any]] = []
    total = Decimal(0)
    for section in structure.get("sections", []):
        questions = section.get("questions", [])
        weights = {q["id"]: table[len(q["statements"])] if q["type"] == "true_false" else fixed[q["type"]]
                   for q in questions}
        points = sum(weights.values(), Decimal(0))
        total += points
        uniform = len(set(weights.values())) <= 1
        rule: dict[str, Any] = {"points": _text(points), "weights": {qid: "1" if uniform else _text(weight)
                                                                    for qid, weight in weights.items()}}
        counts = _statement_counts(questions)
        if counts:
            rule["true_false"] = {"mode": "thpt"}
            ladders = {str(count): [_text(value / table[count]) for value in table[:count + 1]]
                       for count in sorted(counts) if count != 4}
            if ladders:
                rule["true_false"]["ladders"] = ladders
        sections.append(rule)
    return {"total": _text(total), "sections": sections}
