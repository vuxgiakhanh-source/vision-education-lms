"""Resolve Word list labels and restart counters at the correct nesting level."""
import re
import xml.etree.ElementTree as ET

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"

_ROMAN = [(1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"),
          (50, "L"), (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")]


def _roman(n: int) -> str:
    out = []
    for value, letters in _ROMAN:
        while n >= value:
            out.append(letters)
            n -= value
    return "".join(out)


def _format_number(n: int, fmt: str) -> str | None:
    if fmt == "decimal":
        return str(n)
    if fmt in ("upperLetter", "lowerLetter") and 1 <= n <= 26:
        letter = chr(ord("A") + n - 1)
        return letter if fmt == "upperLetter" else letter.lower()
    if fmt in ("upperRoman", "lowerRoman") and n > 0:
        return _roman(n) if fmt == "upperRoman" else _roman(n).lower()
    return None


class Numbering:
    """Dựng lại nhãn mà Word tự đánh số (w:numPr) để bộ đọc thấy giống người đọc.

    Đề thật hay dùng danh sách tự động "Câu %1:" cho câu và "%1." dạng chữ hoa cho phương án: chữ "Câu 1:" hay
    "A." không nằm trong văn bản. Trước đây các câu này bị bỏ qua hoàn toàn (Đề 3 mất 21/22 câu).
    Bộ đếm theo (numId, cấp); lên cấp trên thì cấp dưới đếm lại, đúng cách Word hiển thị phổ biến.
    """

    def __init__(self, numbering_xml: bytes) -> None:
        self.levels: dict[tuple[str, str], tuple[str, str, int]] = {}
        self.counters: dict[tuple[str, str], int] = {}
        if not numbering_xml:
            return
        root = ET.fromstring(numbering_xml)
        abstract: dict[str, dict[str, tuple[str, str, int]]] = {}
        for node in root.iter(W + "abstractNum"):
            levels = {}
            for lvl in node.iter(W + "lvl"):
                fmt = lvl.find(W + "numFmt")
                text = lvl.find(W + "lvlText")
                start = lvl.find(W + "start")
                levels[lvl.get(W + "ilvl", "0")] = (
                    fmt.get(W + "val", "decimal") if fmt is not None else "decimal",
                    text.get(W + "val", "") if text is not None else "",
                    int(start.get(W + "val", "1")) if start is not None and start.get(W + "val", "1").isdigit() else 1,
                )
            abstract[node.get(W + "abstractNumId", "")] = levels
        for num in root.iter(W + "num"):
            ref = num.find(W + "abstractNumId")
            levels = dict(abstract.get(ref.get(W + "val", "") if ref is not None else "", {}))
            for override in num.iter(W + "lvlOverride"):
                start = override.find(W + "startOverride")
                ilvl = override.get(W + "ilvl", "0")
                if start is not None and ilvl in levels and start.get(W + "val", "").isdigit():
                    fmt, text, _ = levels[ilvl]
                    levels[ilvl] = (fmt, text, int(start.get(W + "val")))
            for ilvl, level in levels.items():
                self.levels[(num.get(W + "numId", ""), ilvl)] = level

    def label(self, paragraph: ET.Element) -> str | None:
        ppr = paragraph.find(W + "pPr")
        num_pr = ppr.find(W + "numPr") if ppr is not None else None
        if num_pr is None:
            return None
        num_id_el, ilvl_el = num_pr.find(W + "numId"), num_pr.find(W + "ilvl")
        num_id = num_id_el.get(W + "val", "") if num_id_el is not None else ""
        ilvl = ilvl_el.get(W + "val", "0") if ilvl_el is not None else "0"
        level = self.levels.get((num_id, ilvl))
        if level is None or num_id == "0":
            return None
        fmt, text, start = level
        key = (num_id, ilvl)
        current = self.counters.get(key, start - 1) + 1
        self.counters[key] = current
        for (other_id, other_lvl) in list(self.counters):  # cấp dưới đếm lại khi cấp trên tăng
            if other_id == num_id and other_lvl.isdigit() and ilvl.isdigit() and int(other_lvl) > int(ilvl):
                del self.counters[(other_id, other_lvl)]
        rendered = _format_number(current, fmt)
        if rendered is None or "%" not in text:
            return None
        return re.sub(r"%\d", rendered, text)
