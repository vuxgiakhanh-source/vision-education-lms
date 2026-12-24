"""Đọc một đoạn Word thành dãy ô ký tự (`Cell`): chữ, dấu tô đáp án, công thức và hình.

Cách hiểu câu hỏi từ dãy ô này nằm ở `docx_reader.py`.
"""

from __future__ import annotations

import re
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from dataclasses import dataclass

from defusedxml.ElementTree import fromstring as safe_fromstring

from .docx_numbering import W
from .mathtype import MAX_OBJECT_BYTES, Formula, formula_from_ole
from .model import Block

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


@dataclass
class Cell:
    """Một ký tự của đoạn kèm cờ đánh dấu và (nếu là công thức hoặc hình) Block của nó."""

    ch: str
    marked: bool = False
    block: Block | None = None
    color: str = ""


class DocxContext:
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


def load_rels(rels_xml: bytes) -> dict[str, str]:
    if not rels_xml:
        return {}
    out: dict[str, str] = {}
    for rel in safe_fromstring(rels_xml).iter(REL + "Relationship"):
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


def _object_block(obj: ET.Element, ctx: DocxContext) -> Block:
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


def _walk_run(run: ET.Element, cells: list[Cell], ctx: DocxContext, marked: bool, color: str) -> None:
    for child in run:
        ctag = child.tag
        if ctag == W + "t":
            for ch in child.text or "":
                cells.append(Cell(ch, marked, color=color))
        elif ctag == W + "tab":
            cells.append(Cell("\t", False))
        elif ctag in (W + "br", W + "cr"):
            cells.append(Cell("\n", False))
        elif ctag == W + "noBreakHyphen":
            cells.append(Cell("-", marked, color=color))
        elif ctag == W + "sym":
            ch = _sym_char(child)
            if ch == UNKNOWN_SYMBOL:
                ctx.unknown_symbols += 1
            cells.append(Cell(ch, marked, color=color))
        elif ctag == W + "object":
            cells.append(Cell(FORMULA_CH, marked, _object_block(child, ctx)))
        elif ctag == W + "pict":
            rid = next((i.get(R + "id") for i in child.iter(V + "imagedata")), None)
            cells.append(Cell(IMAGE_CH, marked, ctx.image_block("image", rid)))
        elif ctag == W + "drawing":
            rid = next((b.get(R + "embed") for b in child.iter(A + "blip")), None)
            cells.append(Cell(IMAGE_CH, marked, ctx.image_block("image", rid)))
        elif ctag == MC + "AlternateContent" and (branch := _alternate_branch(child)) is not None:
            _walk_run(branch, cells, ctx, marked, color)


def walk_cells(parent: ET.Element, cells: list[Cell], ctx: DocxContext) -> None:
    for el in parent:
        tag = el.tag
        if tag == W + "r":
            _walk_run(el, cells, ctx, _run_marked(el), _run_color(el))
        elif tag in (M + "oMath", M + "oMathPara"):
            latex = _simple_omml(el)
            cells.append(Cell(FORMULA_CH, False, Block(kind="formula", latex=latex or "", latex_source="omml")))
        elif tag in (
            W + "hyperlink", W + "ins", W + "moveTo", W + "smartTag", W + "sdt", W + "sdtContent", W + "fldSimple",
            W + "customXml", W + "dir", W + "bdo",
        ):
            walk_cells(el, cells, ctx)
        elif tag == MC + "AlternateContent" and (branch := _alternate_branch(el)) is not None:
            walk_cells(branch, cells, ctx)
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


def cell_text(cells: list[Cell]) -> str:
    return "".join(c.ch for c in cells)


def nfc(chars: list[str]) -> str:
    # Word soạn bằng bộ gõ "Unicode tổ hợp" lưu chữ và dấu thành hai ký tự ("ô" + dấu huyền); nhiều font vẽ dấu
    # tách rời ("đồ` thị"). Ghép về dạng dựng sẵn khi xuất chữ, không đổi chỉ số ô dùng để dò đáp án.
    return unicodedata.normalize("NFC", "".join(chars))


def cell_blocks(cells: list[Cell], start: int, end: int | None = None) -> list[Block]:
    out: list[Block] = []
    buf: list[str] = []
    for c in cells[start:end]:
        if c.block is None:
            buf.append(" " if c.ch in "\t\n" else c.ch)
        else:
            if buf:
                out.append(Block("text", nfc(buf)))
                buf = []
            out.append(c.block)
    if buf:
        out.append(Block("text", nfc(buf)))
    return [b for b in out if not (b.kind == "text" and not b.text.strip())]


def is_marked(cells: list[Cell], start: int, end: int) -> bool:
    return any(c.marked and not c.ch.isspace() for c in cells[start:end])
