"""Đọc đề Word (.docx) thành ParsedDocument.

Chỉ dùng thư viện chuẩn. Chữ chỉ để định vị câu, phương án và dấu đáp án; công thức MathType và hình
được giữ dưới dạng Block tham chiếu tệp ảnh, không dịch ra chữ.

Quy tắc an toàn: mọi điều không chắc thành Flag, đáp án không có bằng chứng thì là "missing".
"""

from __future__ import annotations

import re
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass

from app.modules.exams.domain.grading import short_matches
from app.modules.exams.source_files.safety import open_docx_parts, read_docx_part

from .model import (
    Answer,
    Block,
    ParsedDocument,
    Question,
    QuestionKind,
    Section,
)
from .answer_text import (
    RE_CHOSEN,
    RE_SHORT_ANSWER,
    RE_SOLUTION_SHORT_ANSWER,
    answer_key_pairs,
    short_answer_value,
    statement_label,
    tf_conclusion,
    tf_verdict,
    tf_verdicts,
    verdict_value,
)
from .headings import (
    RE_FIRST_PART,
    UNTITLED_SECTION,
    exam_code,
    exam_heading_number,
    infer_untitled_first_part,
    section_kind,
)
from .mathtype import MAX_OBJECT_BYTES, Formula, formula_from_ole
from .validators import validate
from .vector_check import verified_vector_choice

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
M = "{http://schemas.openxmlformats.org/officeDocument/2006/math}"
V = "{urn:schemas-microsoft-com:vml}"
O = "{urn:schemas-microsoft-com:office:office}"
A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"
MC = "{http://schemas.openxmlformats.org/markup-compatibility/2006}"

FORMULA_CH = ""
IMAGE_CH = ""

BROWSER_IMAGE_EXT = {"png", "jpg", "jpeg", "gif", "bmp", "webp"}

RE_SECTION = re.compile(r"^\s*PH[ẦA]N\s+([IVX]+|\d+)\b", re.IGNORECASE)
RE_DECLARED = re.compile(r"từ\s+câu\s*(\d+)\s*(?:đến|tới|-)\s*(?:câu\s*)?(\d+)", re.IGNORECASE)
RE_SECTION_INSTRUCTION = re.compile(r"^\s*(?:(?:học sinh|thí sinh|học viên)\s+)?trả lời\s+từ\s+câu\b", re.IGNORECASE)
RE_COVER_TABLE = re.compile(r"\b(?:họ\s+và\s+tên|số\s+báo\s+danh|năm\s+học|thời\s+gian\s+làm\s+bài)\b", re.IGNORECASE)
# "Câu 6Một ..." hoặc "Câu 6<tab>Một ..." (thiếu dấu sau số) vẫn là câu mới nếu chữ hoặc tab đứng ngay sau số; "Câu 6 bạn nào..." thì không.
RE_QUESTION = re.compile(r"^\s*(?:C[âa]u|B[àa]i)\s*(\d+)(?:\s*[.:)]|(?=[^\W\d_])|(?=	))", re.IGNORECASE)
# Ý đúng/sai "a) ..." hoặc dòng phương án "A. ... B. ...". Một mình "A. TRẮC NGHIỆM" là tiêu đề, không tính.
RE_ORPHAN_ITEM = re.compile(r"^\s*(?:[a-d]\)\s*\S|A\.\s*\S.*\bB\.)")
# "Lời giải", "Lời giải chi tiết", "Hướng dẫn giải", "Giải chi tiết"; chữ "Giải" chỉ nhận khi đứng riêng một dòng
# (đề thật 6802 câu 4 phần III), để câu "Giải phương trình ..." không bị coi là lời giải.
RE_SOLUTION = re.compile(
    r"^\s*(?:(?:L[ờo]i|H(?:ướ|uo)ng\s*d[ẫa]n)\s*gi[ảa]i(?:\s*chi\s*ti[ếe]t)?|Gi[ảa]i\s*chi\s*ti[ếe]t|Gi[ảa]i(?=\s*[:.]?\s*$))"
    r"\b[\s:.\-]*",
    re.IGNORECASE,
)


OPTION_LABELS = "ABCD"
STATEMENT_LABELS = "abcd"


@dataclass
class _Cell:
    """Một ký tự của đoạn kèm cờ đánh dấu và (nếu là công thức hoặc hình) Block của nó."""

    ch: str
    marked: bool = False
    block: Block | None = None
    color: str = ""


class _Context:
    def __init__(self, rels: dict[str, str], zf: zipfile.ZipFile | None = None) -> None:
        self.rels = rels
        self.zf = zf
        self.assets: list[str] = []
        self._latex_cache: dict[str, Formula | None] = {}
        self.unknown_symbols = 0  # ký hiệu w:sym không dịch được, đã thay bằng □

    def formula_for(self, rid: str | None) -> Formula | None:
        """Công thức từ đối tượng nhúng (r:id của o:OLEObject): LaTeX MathType ghi sẵn, nếu không thì giải mã MTEF."""
        target = self.rels.get(rid or "", "")
        if not target or self.zf is None or not target.startswith("word/embeddings/"):
            return None
        if target not in self._latex_cache:
            formula = None
            try:
                info = self.zf.getinfo(target)
                if info.file_size <= MAX_OBJECT_BYTES:
                    formula = formula_from_ole(self.zf.read(target))
            except KeyError:
                pass
            self._latex_cache[target] = formula
        return self._latex_cache[target]

    def image_block(self, kind: str, rid: str | None) -> Block:
        target = self.rels.get(rid or "", "")
        ext = target.rsplit(".", 1)[-1].lower() if "." in target else ""
        return Block(
            kind=kind,  # type: ignore[arg-type]
            ref=target,
            needs_conversion=bool(target) and ext not in BROWSER_IMAGE_EXT,
        )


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


class _Numbering:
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


def _load_rels(rels_xml: bytes) -> dict[str, str]:
    if not rels_xml:
        return {}
    out: dict[str, str] = {}
    for rel in ET.fromstring(rels_xml).iter(REL + "Relationship"):
        target = rel.get("Target", "")
        if rel.get("TargetMode") == "External":
            continue
        out[rel.get("Id", "")] = target.lstrip("/") if target.startswith("/") else f"word/{target}"
    return out


_NO_FILL = {"", "auto", "FFFFFF", "ffffff", "none"}


def _run_marked(run: ET.Element) -> bool:
    """Dấu cô dùng để chỉ đáp án: tô nền (highlight), tô nền kiểu shading, hoặc gạch chân."""
    rpr = run.find(W + "rPr")
    if rpr is None:
        return False
    hl = rpr.find(W + "highlight")
    if hl is not None and hl.get(W + "val") != "none":
        return True
    shd = rpr.find(W + "shd")
    if shd is not None and shd.get(W + "fill", "") not in _NO_FILL:
        return True
    u = rpr.find(W + "u")
    return u is not None and u.get(W + "val") != "none"


def _run_color(run: ET.Element) -> str:
    rpr = run.find(W + "rPr")
    color = rpr.find(W + "color") if rpr is not None else None
    value = color.get(W + "val", "") if color is not None else ""
    return "" if value in ("auto", "000000") else value.upper()


def _object_block(obj: ET.Element, ctx: _Context) -> Block:
    rid = None
    for img in obj.iter(V + "imagedata"):
        rid = img.get(R + "id")
        break
    ole = obj.find(O + "OLEObject")
    prog = (ole.get("ProgID", "") if ole is not None else "").lower()
    is_formula = "equation" in prog or "mathtype" in prog or "dsmt" in prog
    block = ctx.image_block("formula" if is_formula else "image", rid)
    if is_formula and ole is not None:
        formula = ctx.formula_for(ole.get(R + "id"))
        if formula is not None:
            block.latex, block.latex_source = formula.latex, formula.source
            block.latex_unverified = list(formula.unverified)
    return block


# Phông Symbol (w:sym, Insert > Symbol) đặt ký tự ở mã riêng của phông, không phải Unicode. Bảng theo bảng mã Adobe
# Symbol cho các ký hiệu toán hay gặp; mã lạ thì thay bằng □ và báo cô (không đoán).
_SYMBOL_FONT = {
    0x22: "∀", 0x24: "∃", 0x27: "∋", 0x2A: "∗", 0x2D: "−", 0x40: "≅", 0x5C: "∴", 0x5E: "⊥", 0x7E: "∼",
    0xA2: "′", 0xA3: "≤", 0xA5: "∞", 0xAB: "↔", 0xAC: "←", 0xAD: "↑", 0xAE: "→", 0xAF: "↓", 0xB0: "°", 0xB1: "±",
    0xB2: "″", 0xB3: "≥", 0xB4: "×", 0xB5: "∝", 0xB6: "∂", 0xB7: "•", 0xB8: "÷", 0xB9: "≠", 0xBA: "≡", 0xBB: "≈",
    0xBC: "…", 0xC6: "∅", 0xC7: "∩", 0xC8: "∪", 0xC9: "⊃", 0xCA: "⊇", 0xCB: "⊄", 0xCC: "⊂", 0xCD: "⊆", 0xCE: "∈",
    0xCF: "∉", 0xD0: "∠", 0xD1: "∇", 0xD5: "∏", 0xD6: "√", 0xD7: "⋅", 0xD8: "¬", 0xD9: "∧", 0xDA: "∨", 0xDB: "⇔",
    0xDC: "⇐", 0xDD: "⇑", 0xDE: "⇒", 0xDF: "⇓", 0xE5: "∑", 0xF2: "∫",
}
_SYMBOL_UPPER = "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ"  # mã 0x41-0x5A của phông Symbol
_SYMBOL_LOWER = "αβχδεφγηιϕκλμνοπθρστυϖωξψζ"  # mã 0x61-0x7A
UNKNOWN_SYMBOL = "□"


def _sym_char(sym: ET.Element) -> str:
    font = sym.get(W + "font", "").lower()
    try:
        code = int(sym.get(W + "char", ""), 16)
    except ValueError:
        return UNKNOWN_SYMBOL
    if code >= 0xF000:  # Word lưu mã phông ký hiệu cộng 0xF000
        code -= 0xF000
    if "symbol" not in font:
        return chr(code) if 0x20 <= code < 0xE000 and font in ("", "times new roman", "arial", "cambria math") else UNKNOWN_SYMBOL
    if 0x41 <= code <= 0x5A:
        return _SYMBOL_UPPER[code - 0x41]
    if 0x61 <= code <= 0x7A:
        return _SYMBOL_LOWER[code - 0x61]
    if code in _SYMBOL_FONT:
        return _SYMBOL_FONT[code]
    return chr(code) if 0x20 <= code < 0x7F else UNKNOWN_SYMBOL


def _alternate_branch(el: ET.Element) -> ET.Element | None:
    """Nhánh đọc của mc:AlternateContent: Fallback (VML, bộ đọc đã hiểu), không có thì Choice đầu tiên."""
    fallback = el.find(MC + "Fallback")
    return fallback if fallback is not None else el.find(MC + "Choice")


def _walk_run(run: ET.Element, cells: list[_Cell], ctx: _Context, marked: bool, color: str) -> None:
    for child in run:
        ctag = child.tag
        if ctag == W + "t":
            for ch in child.text or "":
                cells.append(_Cell(ch, marked, color=color))
        elif ctag == W + "tab":
            cells.append(_Cell("\t", False))
        elif ctag in (W + "br", W + "cr"):
            cells.append(_Cell("\n", False))
        elif ctag == W + "noBreakHyphen":
            cells.append(_Cell("-", marked, color=color))
        elif ctag == W + "sym":
            ch = _sym_char(child)
            if ch == UNKNOWN_SYMBOL:
                ctx.unknown_symbols += 1
            cells.append(_Cell(ch, marked, color=color))
        elif ctag == W + "object":
            cells.append(_Cell(FORMULA_CH, marked, _object_block(child, ctx)))
        elif ctag == W + "pict":
            rid = next((i.get(R + "id") for i in child.iter(V + "imagedata")), None)
            cells.append(_Cell(IMAGE_CH, marked, ctx.image_block("image", rid)))
        elif ctag == W + "drawing":
            rid = next((b.get(R + "embed") for b in child.iter(A + "blip")), None)
            cells.append(_Cell(IMAGE_CH, marked, ctx.image_block("image", rid)))
        elif ctag == MC + "AlternateContent" and (branch := _alternate_branch(child)) is not None:
            _walk_run(branch, cells, ctx, marked, color)


def _walk(parent: ET.Element, cells: list[_Cell], ctx: _Context) -> None:
    for el in parent:
        tag = el.tag
        if tag == W + "r":
            _walk_run(el, cells, ctx, _run_marked(el), _run_color(el))
        elif tag in (M + "oMath", M + "oMathPara"):
            latex = _simple_omml(el)
            cells.append(_Cell(FORMULA_CH, False, Block(kind="formula", latex=latex or "", latex_source="omml")))
        elif tag in (
            W + "hyperlink", W + "ins", W + "moveTo", W + "smartTag", W + "sdt", W + "sdtContent", W + "fldSimple",
            W + "customXml", W + "dir", W + "bdo",
        ):
            _walk(el, cells, ctx)
        elif tag == MC + "AlternateContent" and (branch := _alternate_branch(el)) is not None:
            _walk(branch, cells, ctx)
        # w:del, w:moveFrom (chữ đã bị xóa/chuyển đi khi theo dõi thay đổi) và các thẻ còn lại được bỏ qua


def _simple_omml(element: ET.Element) -> str | None:
    """Đọc chuỗi toán và ngoặc OMML có cấu trúc đã biết, ví dụ y=f(x)."""
    if element.tag == M + "r":
        if any(child.tag not in (M + "t", M + "rPr", W + "rPr") for child in element):
            return None
        text = "".join(child.text or "" for child in element.findall(M + "t"))
        return text if re.fullmatch(r"[a-zA-Z0-9 +.,=<>/()|\-:]*", text) else None
    if element.tag == M + "d":
        properties = element.find(M + "dPr")
        if properties is not None and any(child.tag != M + "ctrlPr" for child in properties):
            return None  # ngoặc tùy chỉnh cần được đọc đúng ký hiệu trước khi hiển thị
        expressions = element.findall(M + "e")
        if len(expressions) == 1:
            expression = _simple_omml(expressions[0])
            return f"({expression})" if expression is not None else None
    if element.tag in (M + "oMath", M + "oMathPara", M + "e"):
        parts = [_simple_omml(child) for child in element if child.tag != M + "oMathParaPr"]
        if all(part is not None for part in parts):
            return "".join(part for part in parts if part is not None)
    return None


def _text(cells: list[_Cell]) -> str:
    return "".join(c.ch for c in cells)


def _nfc(chars: list[str]) -> str:
    # Word soạn bằng bộ gõ "Unicode tổ hợp" lưu chữ và dấu thành hai ký tự ("ô" + dấu huyền); nhiều font vẽ dấu
    # tách rời ("đồ` thị"). Ghép về dạng dựng sẵn khi xuất chữ, không đổi chỉ số ô dùng để dò đáp án.
    return unicodedata.normalize("NFC", "".join(chars))


def _blocks(cells: list[_Cell], start: int, end: int | None = None) -> list[Block]:
    out: list[Block] = []
    buf: list[str] = []
    for c in cells[start:end]:
        if c.block is None:
            buf.append(" " if c.ch in "\t\n" else c.ch)
        else:
            if buf:
                out.append(Block("text", _nfc(buf)))
                buf = []
            out.append(c.block)
    if buf:
        out.append(Block("text", _nfc(buf)))
    return [b for b in out if not (b.kind == "text" and not b.text.strip())]


def _is_marked(cells: list[_Cell], start: int, end: int) -> bool:
    return any(c.marked and not c.ch.isspace() for c in cells[start:end])


def _labelled_segments(text: str, expected: str, labels: str, closer: str):
    """Tách một dòng phương án/ý thành [(nhãn, bắt đầu nhãn, bắt đầu nội dung, kết thúc)].

    Dòng phải bắt đầu đúng nhãn kế tiếp mong đợi (đã bỏ khoảng trắng đầu). Các nhãn sau phải theo thứ tự
    và đứng sau khoảng trắng, công thức hoặc dấu chấm cuối phương án trước (đề gõ thiếu tab: "C. ….D. …"). Nhờ vậy câu như "cho điểm C. Có bao nhiêu..." không bị nhầm.
    Trả None nếu dòng không phải dòng phương án.
    """
    lead = len(text) - len(text.lstrip())
    m = re.compile(rf"{re.escape(expected)}\s*{closer}").match(text, lead)
    if not m:
        return None
    starts = [(expected, lead, m.end())]
    idx = labels.index(expected)
    pos = m.end()
    for nxt in labels[idx + 1 :]:
        found = re.compile(rf"(?<=[\s.{FORMULA_CH}{IMAGE_CH}]){re.escape(nxt)}\s*{closer}").search(text, pos)
        if not found:
            break
        starts.append((nxt, found.start(), found.end()))
        pos = found.end()
    segments = []
    for i, (label, start, content_start) in enumerate(starts):
        end = starts[i + 1][1] if i + 1 < len(starts) else len(text)
        segments.append((label, start, content_start, end))
    return segments


def _section_kind(title: str) -> QuestionKind:
    return section_kind(title)  # type: ignore[return-value]


def _short_answer_suggestion(cells: list[_Cell], start: int) -> tuple[str | None, str | None, str]:
    """Đáp số gợi ý cho câu trả lời ngắn từ dòng "Đáp án: ...". Trả (giá trị, mã cờ, lời nhắn).

    Chỉ đề xuất khi chắc chắn là một số, vì bộ chấm so khớp số: "9." hay "1,6m" mà để nguyên thì học sinh
    ghi đúng "9", "1,6" vẫn bị 0 điểm. Đáp số là công thức thì dùng LaTeX nếu nó là một số, nếu không để cô nhập.
    """
    parts: list[str] = []
    has_formula = False
    for cell in cells[start:]:
        if cell.block is not None and cell.block.kind == "formula":
            has_formula = True
            latex = cell.block.latex.replace("{,}", ",").replace("{.}", ".")
            # Ký hiệu độ trong MathType: 109^{0}, 30^{\circ} -> 109°, để được cắt như một đơn vị.
            latex = re.sub(r"\^\{?\s*(?:\\circ|0|o)\s*\}?", "°", latex)
            parts.append(re.sub(r"[\s{}]", "", latex) if latex else "\x00")
        elif cell.block is not None:
            parts.append("\x00")
        else:
            parts.append(cell.ch)
    raw = "".join(parts)
    if "\x00" in raw or (has_formula and not raw.strip().rstrip(".;,:").strip()):
        return None, "answer_is_formula", "Đáp số nằm trong công thức không đọc được thành số; cô nhập tay."
    return short_answer_value(raw)


class _Builder:
    def __init__(self, doc: ParsedDocument) -> None:
        self.doc = doc
        self.section: Section | None = None
        self.q: Question | None = None
        self.mode = "stem"
        self.solution_statement: str | None = None
        self.conflicting_statements: set[str] = set()
        self.pending_last_statement: tuple[list[_Cell], int] | None = None
        self.tables_skipped = 0
        # Màu chữ của nhãn từng phương án theo câu (id câu -> {nhãn: màu}), để nhận "một phương án khác màu".
        self.option_colors: dict[int, dict[str, str]] = {}
        # Bảng/dòng đáp án trắc nghiệm theo phần (id phần -> {số câu: phương án}).
        self.key_tables: dict[int, dict[int, str]] = {}
        self.ctx: _Context | None = None  # để đọc công thức/hình bên trong ô bảng
        self.exam = 1
        self.exam_number: int | None = None  # số ghi trên tiêu đề "ĐỀ n" gần nhất

    # ----- cấu trúc -----
    def _implicit_section(self) -> Section:
        if self.section is None:
            self.section = Section(title=UNTITLED_SECTION, exam=self.exam)
            self.doc.sections.append(self.section)
        return self.section

    def _exam_has_questions(self) -> bool:
        return any(s.exam == self.exam and s.questions for s in self.doc.sections)

    def start_section(self, title: str) -> None:
        self.finish_question()
        declared = RE_DECLARED.search(title)
        if RE_FIRST_PART.match(title) and self._exam_has_questions():
            # "PHẦN I" xuất hiện lại sau khi đề hiện tại đã có câu: tệp gộp nhiều đề mà thiếu tiêu đề "ĐỀ n".
            self.exam += 1
        infer_untitled_first_part(self.doc.sections, self.exam, title)
        self.section = Section(
            exam=self.exam,
            title=" ".join(title.split()),
            kind=_section_kind(title),
            declared_first=int(declared.group(1)) if declared else None,
            declared_last=int(declared.group(2)) if declared else None,
        )
        self.doc.sections.append(self.section)
        self.q = None

    def start_exam(self, number: int) -> None:
        """Tiêu đề "ĐỀ n": câu sau đó thuộc đề mới, không nối vào phần cuối của đề trước."""
        self.finish_question()
        self.exam_number = number
        if self._exam_has_questions():
            self.exam += 1
        self.section = None
        self.q = None

    def start_question(self, number: int, stem: list[Block]) -> None:
        self.finish_question()
        section = self.section
        if section is not None and section.questions and number == 1 and section.questions[-1].number > 1:
            # Số câu quay về 1 mà không có tiêu đề phần: đây là phần (hoặc đề) mới thiếu tiêu đề. Nếu cứ nối vào
            # phần cũ, cả loạt câu sẽ mang sai loại (ví dụ trắc nghiệm bị coi là trả lời ngắn và mất phương án).
            if sum(1 for s in self.doc.sections if s.exam == self.exam) >= 2:
                # Đề hiện tại đã đủ nhiều phần mà số câu lại về 1: sang đề tiếp theo của tệp gộp nhiều đề.
                self.exam += 1
            self.section = Section(title=UNTITLED_SECTION, exam=self.exam)
            self.section.add_flag(
                "section_inferred",
                "Số câu bắt đầu lại từ 1 mà không có tiêu đề phần; đã tách thành phần mới, loại câu suy ra từ nội dung. "
                "Cô kiểm lại ranh giới phần.",
            )
            self.doc.sections.append(self.section)
        section = self._implicit_section()
        self.q = Question(number=number, kind=section.kind, stem=stem)
        section.questions.append(self.q)
        self.mode = "stem"
        self.solution_statement = None
        self.conflicting_statements.clear()
        self.pending_last_statement = None

    # ----- nội dung -----
    def add_options(self, segments, cells: list[_Cell], kind: QuestionKind) -> None:
        q = self.q
        assert q is not None
        for label, start, content_start, end in segments:
            if label in q.options:
                q.add_flag("options_restart", f"Phương án {label} xuất hiện hai lần; có thể lẫn với lời giải.")
                continue
            q.options[label] = _blocks(cells, content_start, end)
            if _is_marked(cells, start, end):
                q.marked.append(label)
            label_color = next((c.color for c in cells[start:content_start] if not c.ch.isspace()), "")
            self.option_colors.setdefault(id(q), {})[label] = label_color
        if q.kind == "unknown":
            q.kind = kind
        self.mode = "stem"

    def _try_labelled(self, q: Question, text: str, cells: list[_Cell]) -> bool:
        """Nhận dòng phương án A–D hoặc ý a)–d) của câu hiện tại. True nếu đã xử lý dòng."""
        if q.kind == "short_answer":
            # Câu nằm trong phần trả lời ngắn nhưng có dòng phương án đầy đủ: tin nội dung hơn tiêu đề, báo cô kiểm.
            segments = None if q.options or self.mode == "solution" else _labelled_segments(text, "A", OPTION_LABELS, r"[.)]")
            # Dòng mẫu "A. B. C. D." trống không phải phương án thật: không đổi loại câu.
            filled = [s for s in segments or [] if _blocks(cells, s[2], s[3])]
            if segments and len(segments) >= 2 and len(filled) >= 2:
                q.kind = "multiple_choice"
                q.add_flag("kind_overridden", "Câu thuộc phần trả lời ngắn nhưng có phương án A–D; đã đọc như trắc nghiệm.")
                self.add_options(segments, cells, "multiple_choice")
                return True
            return False
        if q.kind == "multiple_choice":
            families = [(OPTION_LABELS, r"[.)]", "multiple_choice")]
        elif q.kind == "true_false":
            families = [(STATEMENT_LABELS, r"\)", "true_false")]
        else:
            families = [(OPTION_LABELS, r"[.)]", "multiple_choice"), (STATEMENT_LABELS, r"\)", "true_false")]
        have = list(q.options)
        for labels, closer, kind in families:
            if have and have[0] not in labels:
                continue
            n = len(have)
            if n < 4:
                segments = _labelled_segments(text, labels[n], labels, closer)
                if segments:
                    self.add_options(segments, cells, kind)  # type: ignore[arg-type]
                    return True
            repeated = _labelled_segments(text, labels[0], labels, closer) if have else None
            if repeated:
                if (
                    self.mode == "stem" and kind == "true_false" and have == list(STATEMENT_LABELS[:3])
                    and len(repeated) == 1 and not any(f.code == "options_restart" for f in q.flags)
                ):
                    self.pending_last_statement = (cells, repeated[0][2])
                    return True
                q.add_flag("options_restart", "Có nhóm phương án thứ hai trong cùng câu; có thể lẫn với lời giải.")
                return True
        return False

    def _start_tagged_question(self, number: int, cells: list[_Cell]) -> None:
        # Read only a marker at the beginning of this question's stem. The text
        # and cell offsets remain aligned even if Word splits the marker into runs.
        text = _text(cells)
        marker = re.match(r"\s*\[\[LMS:([^\]\r\n]*)\]\]\s*", text, re.IGNORECASE)
        self.start_question(number, _blocks(cells, marker.end() if marker else 0))
        if self.q is None:
            return
        if marker:
            fields = [field.strip() for field in marker.group(1).split("|")]
            if len(fields) == 3:
                self.q.import_tags = {"knowledge": fields[0], "type": fields[1], "level": fields[2]}
            else:
                self.q.add_flag("invalid_import_tag", "Thẻ LMS phải có đúng ba mục: mã bài, mã dạng, mã mức độ.")
        elif text.lstrip().upper().startswith("[[LMS"):
            self.q.add_flag("invalid_import_tag", "Thẻ LMS bị sai cú pháp hoặc thiếu dấu đóng.")

    def handle_paragraph(self, cells: list[_Cell]) -> None:
        text = _text(cells)
        stripped = text.strip()
        if not stripped:
            return
        # Tiêu đề so khớp trên chữ dựng sẵn (NFC): bộ gõ tổ hợp lưu "Ầ" thành "Â" + dấu huyền.
        heading = unicodedata.normalize("NFC", stripped)

        m = RE_SECTION.match(heading)
        if m:
            self.start_section(heading)
            return

        number = None if RE_QUESTION.match(heading) else exam_heading_number(heading)
        if number is not None and number != self.exam_number:
            self.start_exam(number)
            return

        m = RE_QUESTION.match(text)
        if m:
            self._start_tagged_question(int(m.group(1)), cells[m.end():])
            return

        q = self.q
        if q is None:
            if not self.doc.sections and self.doc.exam_code is None:
                self.doc.exam_code = exam_code(heading)
            section = self.section
            if section is not None and section.declared_first is None and RE_SECTION_INSTRUCTION.match(heading):
                declared = RE_DECLARED.search(heading)
                if declared:
                    section.declared_first, section.declared_last = map(int, declared.groups())
            if section is not None and RE_ORPHAN_ITEM.match(heading) and not any(
                f.code == "unlabeled_question" for f in section.flags
            ):
                # Có ý a)–d) hoặc phương án A–D mà chưa có "Câu n": đề thiếu nhãn câu, nội dung này không vào câu nào.
                section.add_flag(
                    "unlabeled_question",
                    f"Có phương án hoặc ý nằm trước câu đầu tiên của phần, không thuộc câu nào (\"{heading[:60]}\"). "
                    "Đề có thể thiếu nhãn \"Câu n\"; cô sửa tệp gốc rồi tải lại.",
                )
            return

        sol = RE_SOLUTION.match(text)
        if sol:
            self.mode = "solution"
            self.solution_statement = None
            if q.kind == "multiple_choice":
                self._add_solution(text[sol.end() :])
            elif sol.end() < len(cells):
                self._handle_question_line(q, cells[sol.end() :])
            return

        if self.mode == "stem" and self.pending_last_statement is not None:
            self._keep_duplicate_statement(q)
        self._handle_question_line(q, cells)

    def _handle_question_line(self, q: Question, cells: list[_Cell]) -> None:
        text = _text(cells)
        if self.mode == "solution" and q.kind in ("true_false", "unknown"):
            verdicts = tf_verdicts(text)
            if verdicts:
                for label, verdict in verdicts:
                    self._record_verdict(q, label, verdict)
                self.solution_statement = verdicts[-1][0]
                self._add_solution(text)
                return
            # Sau khi đã có ý trong đề, nhãn lặp lại mở lời giải và có thể kéo qua nhiều đoạn.
            label = statement_label(text)
            if self.solution_statement is not None or label in q.options or len(q.options) == len(STATEMENT_LABELS):
                self.solution_statement = label or self.solution_statement
                verdict = tf_conclusion(text)
                if self.solution_statement is not None and verdict is not None:
                    self._record_verdict(q, self.solution_statement, verdict)
                self._add_solution(text)
                return

        if self.section is not None and (pairs := answer_key_pairs(text)) and not RE_QUESTION.match(text):
            self.key_tables.setdefault(id(self.section), {}).update(pairs)
            return

        # Dòng phương án luôn thuộc câu hiện tại, kể cả khi đang trong khối Lời giải
        if self._try_labelled(q, text, cells):
            return

        short_pattern = RE_SOLUTION_SHORT_ANSWER if self.mode == "solution" else RE_SHORT_ANSWER
        short = short_pattern.match(text)
        if short and q.kind in ("short_answer", "unknown"):
            if q.kind == "unknown":
                q.kind = "short_answer"
            value, flag, message = _short_answer_suggestion(cells, short.start(1))
            if value is not None and q.answer.status != "conflict":
                previous = q.answer.value
                if isinstance(previous, str) and not short_matches(value, previous):
                    note = f"Hai đáp số khác nhau trong cùng câu ({previous} và {value}). Cô kiểm lại lời giải."
                    q.answer = Answer("conflict", None, ["text"], note)
                    q.add_flag("answer_sources_disagree", note)
                else:
                    q.answer = Answer("suggested", value, ["text"], message)
            if flag:
                q.add_flag(flag, message, "info" if flag == "answer_unit_removed" else "error")
            return

        if self.mode == "solution":
            self._add_solution(text)
            return

        if q.options:
            q.add_flag("text_after_options", "Có nội dung nằm sau các phương án; đã gộp vào phần đề.", "info")
        q.stem.extend(_blocks(cells, 0))

    def _record_verdict(self, q: Question, label: str, verdict: bool) -> None:
        if label in self.conflicting_statements:
            return
        previous = q.solution_statements.get(label)
        if previous is not None and previous != verdict:
            self.conflicting_statements.add(label)
            q.solution_statements.pop(label)
            q.add_flag("solution_statements_disagree", "Các kết luận đúng/sai trong lời giải mâu thuẫn; cô đối chiếu với đề gốc.")
        else:
            q.solution_statements[label] = verdict

    def _keep_duplicate_statement(self, q: Question) -> None:
        assert self.pending_last_statement is not None
        cells, _ = self.pending_last_statement
        q.stem.extend(_blocks(cells, 0))
        q.add_flag("options_restart", "Nhãn ý bị lặp; đã giữ nội dung trong đề để cô đối chiếu.")
        self.pending_last_statement = None

    def _add_solution(self, text: str) -> None:
        q = self.q
        assert q is not None
        chunk = " ".join(text.replace(FORMULA_CH, "⟦công thức⟧").replace(IMAGE_CH, "⟦hình⟧").split())
        if chunk:
            q.solution_text = (q.solution_text + " " + chunk).strip()
        chosen = RE_CHOSEN.search(text)
        if chosen:
            if q.solution_choice and q.solution_choice != chosen.group(1):
                q.add_flag("solution_choice_twice", "Lời giải ghi hai đáp án khác nhau.")
            q.solution_choice = chosen.group(1)

    def handle_table(self, table: ET.Element) -> None:
        """Nhận bảng bìa, phương án và đáp án trước khi thử lấy nội dung bảng trong câu."""
        rows = [
            [" ".join("".join(t.text or "" for t in tc.iter(W + "t")).split()) for tc in tr.iter(W + "tc")]
            for tr in table.iter(W + "tr")
        ]
        if self.q is None and not self.doc.sections:
            cover = unicodedata.normalize("NFC", " ".join(cell for row in rows for cell in row))
            code = exam_code(cover)
            if code is not None or RE_COVER_TABLE.search(cover):
                if self.doc.exam_code is None:
                    self.doc.exam_code = code
                return
        if self._table_options(table) or self._table_true_false(rows) or self._table_answer_key(rows):
            return
        if self.q is not None and self.mode != "solution" and self.ctx is not None:
            content_rows = []
            for row in table.findall(W + "tr"):
                content_row = []
                for cell in row.findall(W + "tc"):
                    paragraphs = cell.findall(W + "p")
                    if (
                        cell.find(W + "tbl") is not None
                        or cell.find(f"{W}tcPr/{W}vMerge") is not None
                        or cell.find(f"{W}tcPr/{W}gridSpan") is not None
                        or any(child.tag not in (W + "tcPr", W + "p") for child in cell)
                    ):
                        self.note_table()
                        return
                    blocks = []
                    for paragraph in paragraphs:
                        cells: list[_Cell] = []
                        _walk(paragraph, cells, self.ctx)
                        if cells and blocks:
                            blocks.append(Block("text", " "))
                        blocks.extend(_blocks(cells, 0))
                    content_row.append(blocks)
                content_rows.append(content_row)
            if content_rows and content_rows[0] and all(len(row) == len(content_rows[0]) for row in content_rows):
                self.q.stem.append(Block("table", rows=content_rows))
                return
        self.note_table()

    def _table_options(self, table: ET.Element) -> bool:
        """Phương án A–D đặt trong ô bảng ("A. 1." | "B. 2." | ...): đọc theo thứ tự trái-phải, trên-xuống như một dòng."""
        q = self.q
        if q is None or q.options or q.kind not in ("multiple_choice", "unknown") or self.ctx is None:
            return False
        cells: list[_Cell] = []
        for tc in table.iter(W + "tc"):
            for paragraph in tc.findall(W + "p"):
                _walk(paragraph, cells, self.ctx)
            cells.append(_Cell("	"))
        segments = _labelled_segments(_text(cells), "A", OPTION_LABELS, r"[.)]")
        if not segments or len(segments) < 2:
            return False
        self.add_options(segments, cells, "multiple_choice")
        return True

    def _table_true_false(self, rows: list[list[str]]) -> bool:
        q = self.q
        if q is None or q.kind not in ("true_false", "unknown"):
            return False
        found: dict[str, bool] = {}
        for cells in rows:  # dạng "a) Sai" | "b) Đúng" hoặc "a) S" | lời giải
            for cell in cells:
                verdict = tf_verdict(cell)
                if verdict:
                    found[verdict[0]] = verdict[1]
        for header, values in zip(rows, rows[1:], strict=False):  # dạng hàng "a b c d" rồi hàng "Đ S S Đ"
            labels = [h.strip(" )").lower() for h in header]
            if labels and all(len(l) == 1 and l in "abcd" for l in labels) and len(values) == len(labels):
                if all(v.strip().lower() in ("đ", "s", "đúng", "sai") for v in values):
                    found.update({l: verdict_value(v) for l, v in zip(labels, values, strict=True)})
        if not found:
            return False
        for label, verdict in found.items():
            self._record_verdict(q, label, verdict)
        self.mode = "solution"
        self.solution_statement = None
        return True

    def _table_answer_key(self, rows: list[list[str]]) -> bool:
        if self.section is None:
            return False
        pairs: dict[int, str] = {}
        for header, values in zip(rows, rows[1:], strict=False):  # hàng số câu rồi hàng phương án
            numbers = [h for h in header if h.isdigit()]
            letters = [v for v in values if v.strip().upper() in ("A", "B", "C", "D")]
            if len(numbers) >= 3 and len(numbers) == len(letters):
                pairs.update({int(n): v.strip().upper() for n, v in zip(numbers, letters, strict=True)})
        for cells in rows:
            pairs.update(answer_key_pairs(" ".join(cells)))
        if len(pairs) < 3:
            return False
        self.key_tables.setdefault(id(self.section), {}).update(pairs)
        return True

    def note_table(self) -> None:
        self.tables_skipped += 1
        if self.q is not None and self.mode != "solution":  # bảng trong lời giải không hiện cho học sinh
            self.q.add_flag("table_skipped", "Có bảng trong câu này mà bộ đọc chưa đọc (phương án hoặc dữ kiện có thể nằm trong bảng).")

    # ----- chốt câu -----
    def finish_question(self) -> None:
        q = self.q
        if q is None:
            return
        if self.pending_last_statement is not None:
            if set(q.solution_statements) == set(STATEMENT_LABELS):
                cells, start = self.pending_last_statement
                q.options["d"] = _blocks(cells, start)
                if _is_marked(cells, 0, len(cells)):
                    q.marked.append("d")
                q.add_flag("statement_label_inferred", "Ý thứ tư in nhãn a) nhưng lời giải có đủ a)–d). Đã đọc ý thứ tư là d), cô kiểm lại.")
            else:
                self._keep_duplicate_statement(q)
        self._finish_kind(q)
        self._decide_answer(q)
        content = (q.stem, *q.options.values())
        blocks = [block for group in content for root in group for block in root.walk()]
        for block in blocks:
            if block.ref and block.ref not in self.doc.assets:
                self.doc.assets.append(block.ref)
        if any(b.latex_unverified for b in blocks):
            q.add_flag(
                "formula_unverified",
                "Có công thức giải mã từ dữ liệu nhị phân, chứa cấu trúc chưa được đối chiếu với công thức thật; so với ảnh trước khi phát đề.",
            )
        if any(b.latex_source == "omml" and not b.latex for b in blocks):
            q.add_flag("omml_partial", "Có công thức Word chưa dựng được; cô đối chiếu với đề gốc.")
        self.q = None

    def _finish_kind(self, q: Question) -> None:
        if q.kind == "multiple_choice":
            if not q.options:
                q.add_flag("options_missing", "Phần trắc nghiệm nhưng không đọc được phương án nào.")
            elif len(q.options) < 4:
                q.add_flag("options_incomplete", f"Chỉ đọc được {len(q.options)} phương án ({''.join(q.options)}).")
        elif q.kind == "true_false":
            if len(q.options) < 4:
                # Tiêu đề phần ghi rõ "đúng sai" thì phải đủ 4 ý; loại chỉ suy ra thì có thể là câu ít ý hợp lệ.
                explicit = self.section is not None and self.section.kind == "true_false"
                q.add_flag(
                    "statements_incomplete",
                    f"Chỉ đọc được {len(q.options)}/4 ý ({''.join(q.options) or 'không có'}).",
                    "error" if explicit else "info",
                )
        elif q.kind == "short_answer":
            if q.options:
                q.add_flag("kind_mismatch", "Phần trả lời ngắn nhưng câu có phương án.")
        else:
            q.add_flag("kind_unknown", "Không xác định được loại câu.")

    def _color_outlier(self, q: Question) -> str | None:
        """Phương án duy nhất có màu nhãn khác hẳn các phương án còn lại (các phương án kia cùng một màu)."""
        colors = self.option_colors.get(id(q), {})
        if len(colors) < 4:
            return None
        counts: dict[str, int] = {}
        for color in colors.values():
            counts[color] = counts.get(color, 0) + 1
        odd = [label for label, color in colors.items() if counts[color] == 1]
        if len(odd) != 1 or len(counts) != 2:
            return None
        label = odd[0]
        color = colors[label]
        common = next(c for c in counts if c != color) or "000000"
        # Đề 8 không có đáp án: riêng A thiếu màu hoặc dùng 0000CC thay vì 0000FF.
        # Yêu cầu màu tường minh và chênh ít nhất 80/255 ở một kênh RGB.
        if (not re.fullmatch("[0-9A-F]{6}", color) or not re.fullmatch("[0-9A-F]{6}", common)
                or max(abs(a - b) for a, b in zip(bytes.fromhex(color), bytes.fromhex(common))) < 80):
            q.add_flag("ambiguous_label_color", f"Nhãn {label} khác định dạng nhưng màu chưa đủ rõ để chọn đáp án.", "info")
            return None
        return label

    def _decide_answer(self, q: Question) -> None:
        if q.kind == "multiple_choice":
            if not q.marked and (outlier := self._color_outlier(q)):
                q.marked.append(outlier)
                q.add_flag("answer_by_color", f"Phương án {outlier} có màu chữ khác các phương án còn lại; coi là đáp án.", "info")
            marked = [m for m in q.marked if m in q.options]
            if len(marked) > 1:
                q.answer = Answer("conflict", None, ["highlight"], f"Nhiều phương án được đánh dấu: {', '.join(marked)}.")
                q.add_flag("multiple_marked", "Nhiều phương án cùng được đánh dấu.")
            elif len(marked) == 1:
                value = marked[0]
                if q.solution_choice and q.solution_choice != value:
                    q.answer = Answer(
                        "conflict", value, ["highlight", "solution"],
                        f"Phương án được đánh dấu là {value} nhưng lời giải ghi Chọn {q.solution_choice}.",
                    )
                    q.add_flag("answer_sources_disagree", q.answer.note)
                elif q.solution_choice:
                    q.answer = Answer("suggested", value, ["highlight", "solution"], "Hai nguồn khớp.")
                else:
                    q.answer = Answer("suggested", value, ["highlight"], "Một nguồn (dấu đánh dấu).")
            elif q.solution_choice:
                q.answer = Answer("suggested", q.solution_choice, ["solution"], "Một nguồn (lời giải), không có dấu đánh dấu.")
            else:
                q.answer = Answer("missing", None, [], "Không thấy dấu đánh dấu hay lời giải.")
        elif q.kind == "true_false":
            from_solution = q.solution_statements
            solution_complete = bool(q.options) and set(from_solution) == set(q.options)
            if self.conflicting_statements:
                q.answer = Answer("conflict", None, ["solution"], "Các kết luận trong lời giải không khớp nhau.")
                return
            if q.marked:
                values = {label: label in q.marked for label in q.options}
                if solution_complete and values != from_solution:
                    q.answer = Answer("conflict", values, ["highlight", "solution"],
                                      "Ý được đánh dấu khác với kết luận trong lời giải.")
                    q.add_flag("answer_sources_disagree", q.answer.note)
                else:
                    sources = ["highlight", "solution"] if solution_complete else ["highlight"]
                    q.answer = Answer("suggested", values, sources, "Quy ước: ý được đánh dấu là đúng, ý không đánh dấu là sai (chưa xác nhận với cô).")
                    if not solution_complete:
                        q.add_flag("convention_assumed", "Chưa xác nhận quy ước đánh dấu = đúng.", "info")
            elif solution_complete:
                q.answer = Answer("suggested", {label: from_solution[label] for label in q.options}, ["solution"],
                                  "Một nguồn (kết luận từng ý trong lời giải).")
            else:
                q.answer = Answer("missing", None, [], "Không có ý nào được đánh dấu.")
        elif q.kind == "short_answer":
            if q.answer.status == "missing":
                q.answer = Answer("missing", None, [], "Không có đáp số trong tệp.")
        # loại chưa rõ: giữ "missing" mặc định


def _apply_key_tables(doc: ParsedDocument, key_tables: dict[int, dict[int, str]]) -> None:
    """Đối chiếu bảng đáp án trắc nghiệm của từng phần với đáp án đã đọc từ dấu tô và lời giải."""
    for section in doc.sections:
        table = key_tables.get(id(section))
        if not table:
            continue
        for q in section.questions:
            letter = table.get(q.number)
            if q.kind != "multiple_choice" or letter is None or letter not in q.options:
                continue
            current = q.answer
            if current.status == "missing":
                q.answer = Answer("suggested", letter, ["table"], "Một nguồn (bảng đáp án).")
            elif current.status == "suggested" and current.value != letter:
                q.answer = Answer("conflict", current.value, [*current.sources, "table"],
                                  f"Đáp án đã đọc là {current.value} nhưng bảng đáp án ghi {letter}.")
                q.add_flag("answer_sources_disagree", q.answer.note)
            elif current.status == "suggested":
                q.answer = Answer("suggested", letter, [*current.sources, "table"], "Các nguồn khớp nhau.")


def read_docx(data: bytes, source_name: str = "") -> ParsedDocument:
    document_xml, rels_xml, _names, zf = open_docx_parts(data)
    root = ET.fromstring(document_xml)
    body = root.find(W + "body")
    doc = ParsedDocument(source_name=source_name, format="docx")
    if body is None:
        doc.add_flag("empty_document", "Tệp Word không có nội dung.")
        return doc

    ctx = _Context(_load_rels(rels_xml), zf)
    numbering = _Numbering(read_docx_part(zf, "word/numbering.xml"))
    builder = _Builder(doc)
    builder.ctx = ctx
    auto_numbered = 0
    for el in body:
        if el.tag == W + "p":
            cells: list[_Cell] = []
            label = numbering.label(el)
            if label:
                auto_numbered += 1
                cells.extend(_Cell(ch) for ch in label + " ")
            _walk(el, cells, ctx)
            builder.handle_paragraph(cells)
        elif el.tag == W + "tbl":
            builder.handle_table(el)
    builder.finish_question()
    _apply_key_tables(doc, builder.key_tables)
    for q in doc.questions:
        if q.answer.status != "conflict":
            continue
        if choice := verified_vector_choice(q):
            note = f"Đối chiếu bằng phép cộng vectơ cho duy nhất phương án {choice} theo thứ tự trong tệp."
            q.answer = Answer("suggested", choice, ["vector_check"], note)
            q.add_flag("vector_verified", note, "info")
            for flag in q.flags:
                if flag.code in {"multiple_marked", "answer_sources_disagree"}:
                    flag.severity = "info"

    if not doc.questions:
        doc.add_flag("no_questions", "Không tìm thấy câu hỏi nào có dạng \"Câu n.\".")
    if auto_numbered:
        doc.add_flag(
            "auto_numbering_used",
            f"Có {auto_numbered} đoạn dùng đánh số tự động của Word; đã dựng lại nhãn (Câu n, A., ...) để đọc.",
            "info",
        )
    if builder.tables_skipped:
        doc.add_flag("tables_skipped", f"Có {builder.tables_skipped} bảng chưa được đọc (thường là tiêu đề hoặc bảng đáp án).", "info")
    if ctx.unknown_symbols:
        doc.add_flag("unknown_symbols", f"Có {ctx.unknown_symbols} ký hiệu Word chưa đọc được, hiển thị bằng ô vuông.")
    blocks = [b for q in doc.questions for group in (q.stem, *q.options.values()) for root in group for b in root.walk()]
    if any(b.needs_conversion for b in blocks):
        doc.add_flag("formula_needs_conversion", "Công thức/hình dạng WMF hoặc EMF cần đổi sang PNG trước khi hiển thị cho học sinh.", "info")
    formulas = [b for b in blocks if b.kind == "formula"]
    if formulas:
        with_latex = sum(1 for b in formulas if b.latex)
        if with_latex < len(formulas):
            doc.add_flag(
                "formulas_without_latex",
                f"{len(formulas) - with_latex}/{len(formulas)} công thức không mang LaTeX trong tệp; hiển thị bằng ảnh.",
                "info",
            )
    validate(doc)
    if doc.questions and all(q.answer.status == "missing" for q in doc.questions):
        doc.add_flag("no_answer_marks", "Chưa tìm thấy đáp án gợi ý trong tệp. Cô có thể nhập đáp án khi duyệt đề.", "info")
    return doc
