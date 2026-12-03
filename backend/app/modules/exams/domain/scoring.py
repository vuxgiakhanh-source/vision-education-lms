"""Thang điểm cô tự đặt cho một đề: kiểm tra trước khi lưu và gợi ý thang cho đề đang chấm theo thang cũ.

Định dạng (JSON, số ghi dạng chuỗi):
{"total": "10", "sections": [
    {"points": "3", "weights": {"1.1": "1", "1.2": "1"}},
    {"points": "7", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
]}
- Phần theo thứ tự trong đề; `weights` có ĐỦ mã câu của phần. Mọi câu trong một phần có trọng số bằng nhau:
  giá trị trọng số gửi lên bị bỏ qua và lưu "1" cho mọi câu. Điểm câu = điểm phần / số câu của phần.
- Phần có câu đúng/sai phải chọn cách chấm. "thpt": câu 4 ý theo bậc thang THPT cố định (DEFAULT_SCORING),
  câu khác 4 ý chia đều theo ý. "equal": mọi câu chia đều theo ý. Cô không tự đặt bậc thang; `ladders` gửi lên
  bị bỏ qua. Cách tính ở domain/grading.py.
- Tổng điểm các phần bằng `total`. Thang cũ (không có "total") vẫn chấm như trước, xem domain/grading.py.
- Thang đã lưu trước quy tắc này (trọng số khác nhau, `ladders` cho câu khác 4 ý) vẫn được chấm đúng như đã lưu.
"""

from __future__ import annotations

from collections.abc import Mapping
from decimal import Decimal, InvalidOperation
from typing import Any

from app.modules.exams.domain.grading import DEFAULT_SCORING

MAX_TOTAL = Decimal(1000)


def _decimal(value: Any) -> Decimal | None:
    """Số hữu hạn, tối đa 2 chữ số thập phân."""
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
        if exponent < -2:
            return None
    return number


def _text(number: Decimal) -> str:
    return format(number.normalize(), "f")


def _plain(value: Any) -> str:
    return _text(Decimal(str(value)))


def _has_true_false(questions: list[dict[str, Any]]) -> bool:
    return any(q["type"] == "true_false" for q in questions)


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
        if set(rule.get("weights") or {}) != {q["id"] for q in questions}:
            problems.append(f"{label}: trọng số phải có đủ và chỉ gồm các câu của phần.")
        if _has_true_false(questions) and not rule.get("true_false"):
            problems.append(f"{label}: chưa chọn cách chấm câu đúng/sai.")

    if total is not None and points_sum is not None and points_sum != total:
        problems.append(f"Tổng điểm các phần là {_text(points_sum)}, phải bằng tổng điểm {_text(total)}.")
    return problems


def clean_scale(structure: Mapping[str, Any], scoring: Mapping[str, Any]) -> dict[str, Any]:
    """Dạng lưu của thang đã hợp lệ: số viết gọn ("1E+1" thành "10", "1.50" thành "1.5"), trọng số "1" cho mọi câu,
    chỉ giữ cách chấm đúng/sai (không giữ bậc thang) ở phần có câu đúng/sai."""
    sections: list[dict[str, Any]] = []
    for section, rule in zip(structure.get("sections", []), scoring["sections"]):
        questions = section.get("questions", [])
        cleaned: dict[str, Any] = {"points": _plain(rule["points"]), "weights": {q["id"]: "1" for q in questions}}
        if _has_true_false(questions):
            cleaned["true_false"] = {"mode": rule["true_false"]["mode"]}
        sections.append(cleaned)
    return {"total": _plain(scoring["total"]), "sections": sections}


def suggest_scale(structure: Mapping[str, Any]) -> dict[str, Any]:
    """Thang khởi điểm theo quy tắc mới cho đề đang chấm theo thang cũ: điểm mỗi phần bằng điểm tối đa của phần
    theo thang cũ, trọng số bằng nhau, câu đúng/sai chế độ "thpt". Cùng điểm tối đa với thang cũ, nhưng điểm từng câu
    chỉ giữ nguyên khi các câu trong phần cùng điểm tối đa; câu đúng/sai khác 4 ý làm đúng một phần được chia đều
    theo ý thay vì bậc thang cũ (câu 3 ý đúng 2 ý: 2/3 điểm câu, tức 0,333 của 0,5, thay vì 0,25)."""
    table = [Decimal(v) for v in DEFAULT_SCORING["true_false"]]
    fixed = {kind: Decimal(DEFAULT_SCORING[kind]) for kind in ("multiple_choice", "short_answer")}
    sections: list[dict[str, Any]] = []
    total = Decimal(0)
    for section in structure.get("sections", []):
        questions = section.get("questions", [])
        points = sum((table[len(q["statements"])] if q["type"] == "true_false" else fixed[q["type"]]
                      for q in questions), Decimal(0))
        total += points
        rule: dict[str, Any] = {"points": _text(points), "weights": {q["id"]: "1" for q in questions}}
        if _has_true_false(questions):
            rule["true_false"] = {"mode": "thpt"}
        sections.append(rule)
    return {"total": _text(total), "sections": sections}
