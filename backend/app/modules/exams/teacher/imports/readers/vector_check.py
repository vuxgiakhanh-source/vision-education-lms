"""Đối chiếu câu vectơ có nhiều dấu đáp án bằng hệ số của từng điểm."""

import re
from collections import Counter

from .model import Block, Question


def _expression(text: str) -> Counter[str] | None:
    # AB = B - A. Chỉ nhận tổng và hiệu, không bỏ qua phần công thức lạ.
    text = text.replace(r"\,", "").replace(" ", "")
    if not re.fullmatch(r"[+-]?\\overrightarrow\{[A-Z]{2}\}(?:[+-]\\overrightarrow\{[A-Z]{2}\})*", text):
        return None
    result = Counter()
    for sign, start, end in re.findall(r"([+-]?)\\overrightarrow\{([A-Z])([A-Z])\}", text):
        factor = -1 if sign == "-" else 1
        result[start] -= factor
        result[end] += factor
    return result


def _content(blocks: list[Block]) -> str:
    parts = []
    for block in blocks:
        if block.kind == "text" and "$" not in block.text:
            parts.append(block.text)
        elif block.kind == "formula" and block.latex and not block.latex_unverified and "$" not in block.latex:
            parts.append(f"${block.latex}$")
        else:
            return ""
    return " ".join("".join(parts).split())


def verified_vector_choice(q: Question) -> str | None:
    if q.kind != "multiple_choice" or set(q.options) != set("ABCD"):
        return None
    stem = re.sub(r"^\[Mức độ [1-4]\]\s*", "", _content(q.stem))
    total = re.fullmatch(r"Vectơ tổng \$([^$]+)\$ bằng:", stem)
    triangle = re.fullmatch(r"Cho tam giác \$([A-Z]{3})\$\. Chọn phát biểu đúng trong các phát biểu sau\.", stem)
    given = re.fullmatch(
        r"Cho tam giác \$([A-Z]{3})\$ và điểm \$([A-Z])\$ thỏa mãn điều kiện "
        r"\$([^$=]+)=\\overrightarrow\{0\}\$\. Mệnh đề nào sau đây đúng\?", stem,
    )
    if not (total or triangle or given):
        return None
    if triangle or given:
        vertices = set((triangle or given)[1])
        if len(vertices) != 3:
            return None
    if given:
        point = given[2]
        relation = _expression(given[3])
        if (point in vertices or relation is None or abs(relation[point]) != 1
                or set(relation) != vertices | {point}):
            return None

    matches = []
    for label, blocks in q.options.items():
        option = re.fullmatch(r"\$([^$]+)\$\.?", _content(blocks))
        if not option:
            return None
        sides = [total[1], option[1]] if total else option[1].split("=")
        if len(sides) != 2:
            return None
        left, right = map(_expression, sides)
        if left is None or right is None:
            return None
        left.subtract(right)
        if given:
            # Khử điểm phụ bằng điều kiện của đề, rồi kiểm tra đẳng thức với mọi tam giác.
            scale = left[point] * relation[point]
            for name, value in relation.items():
                left[name] -= scale * value
        if not any(left.values()):
            matches.append(label)
    return matches[0] if len(matches) == 1 else None
