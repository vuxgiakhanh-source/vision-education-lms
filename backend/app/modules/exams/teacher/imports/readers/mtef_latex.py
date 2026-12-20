"""Chuyển cây MTEF (mtef.parse) thành LaTeX, kèm danh sách cấu trúc đã dùng.

Hai mức tin cậy:
- VERIFIED_FEATURES: cấu trúc đã có công thức thật mà LaTeX giải ra khớp với LaTeX do chính MathType ghi sẵn
  (đối chiếu trên đề thật của cô ngày 24/11/2026). Dùng thẳng.
- VISUALLY_VERIFIED: không có LaTeX của MathType nhưng đã so bằng mắt với ảnh gốc của công thức thật (20/12/2026).
- Cấu trúc còn lại được giải theo đặc tả nhưng CHƯA có công thức thật để đối chiếu. Vẫn trả LaTeX nhưng
  `unverified` khác rỗng, nơi gọi phải gắn cờ để cô so với ảnh gốc trước khi phát đề.
Cấu trúc không có trong bảng nào ném UnsupportedFormula: nơi gọi giữ ảnh.

Chỉ thêm một cấu trúc vào VERIFIED_FEATURES khi test đối chiếu (tests/test_exam_mtef.py) có công thức thật cho nó.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .mtef import (
    FN_EXPAND,
    FN_FUNCTION,
    FN_LCGREEK,
    FN_MTEXTRA,
    FN_NUMBER,
    FN_SPACE,
    FN_SYMBOL,
    FN_TEXT,
    FN_UCGREEK,
    FN_VARIABLE,
    MtefError,
    Node,
    UnsupportedFormula,
    parse,
)

# Mẫu (selector)
TM_ANGLE, TM_PAREN, TM_BRACE, TM_BRACK, TM_BAR, TM_DBAR, TM_FLOOR, TM_CEILING = range(8)
TM_INTERVAL, TM_ROOT, TM_FRACT, TM_UBAR, TM_OBAR = 9, 10, 11, 12, 13
TM_LIM, TM_SUB, TM_SUP, TM_VEC, TM_HAT = 23, 27, 28, 31, 33

# Chỉ những cấu trúc đã có công thức thật khớp với LaTeX do MathType ghi sẵn (98/98 công thức có đáp án,
# đề thật ngày 24/11/2026). Ngày 03/12/2026 đối chiếu lại trên 10 tệp thật: 177/177 công thức có đáp án khớp,
# thêm ngoặc tròn hai bên, mũ trên nhiều ký tự, chỉ số dưới, ℝ, \backslash và { } (mỗi loại có công thức thật
# khớp, không công thức nào lệch).
# Ngày 20/12/2026 so bằng mắt ảnh gốc (WMF) với LaTeX giải ra trên 8 tệp thật (2937 công thức, 281 công thức bị
# gắn cờ khác nhau): các cấu trúc trong VISUALLY_VERIFIED không có công thức nào lệch nên bỏ cờ. Cấu trúc còn lại
# (mũ trên một ký tự, căn bậc n, ngoặc ‖ ‖ ⌊ ⌋ ⌈ ⌉ ⟨ ⟩, gạch dưới, các viền chữ khác, ba dấu phẩy, chữ Hy Lạp có
# hai dạng viết...) chưa có công thức thật để đối chiếu nên vẫn bị gắn cờ.
VISUALLY_VERIFIED = frozenset(
    {"fence:bar", "greek", "embell:prime", "cases", "pile", "degree", "circ", "function", "fence:brack",
     "fence:brace", "fence:interval", "fence:onesided", "mathbb:N", "overbar", "ruler"}
)
VERIFIED_FEATURES = frozenset(
    {"char", "text", "symbol", "space", "vec", "frac", "sqrt", "sup", "lim", "embell:rarrow", "embell:bar",
     "fence:paren", "hat", "sub", "mathbb:R", "backslash", "brace-char"}
) | VISUALLY_VERIFIED

GREEK = {
    0x3B1: r"\alpha", 0x3B2: r"\beta", 0x3B3: r"\gamma", 0x3B4: r"\delta", 0x3B5: r"\varepsilon", 0x3B6: r"\zeta",
    0x3B7: r"\eta", 0x3B8: r"\theta", 0x3B9: r"\iota", 0x3BA: r"\kappa", 0x3BB: r"\lambda", 0x3BC: r"\mu",
    0x3BD: r"\nu", 0x3BE: r"\xi", 0x3C0: r"\pi", 0x3C1: r"\rho", 0x3C3: r"\sigma", 0x3C4: r"\tau",
    0x3C5: r"\upsilon", 0x3C6: r"\varphi", 0x3C7: r"\chi", 0x3C8: r"\psi", 0x3C9: r"\omega",
    0x3D5: r"\phi", 0x3F5: r"\epsilon", 0x3D1: r"\vartheta",
    0x393: r"\Gamma", 0x394: r"\Delta", 0x398: r"\Theta", 0x39B: r"\Lambda", 0x39E: r"\Xi", 0x3A0: r"\Pi",
    0x3A3: r"\Sigma", 0x3A6: r"\Phi", 0x3A8: r"\Psi", 0x3A9: r"\Omega",
}
# Chữ có hai dạng viết (ε/ϵ, φ/ϕ, θ/ϑ): chọn nhầm lệnh là sai hình chữ. Đề thật chưa có chữ nào trong số này nên
# vẫn gắn cờ riêng. U+03B5 là ε (dạng tròn) nên dịch thành \varepsilon, U+03F5 là ϵ nên dịch thành \epsilon.
GREEK_VARIANTS = frozenset({0x3B5, 0x3F5, 0x3C6, 0x3D5, 0x3B8, 0x3D1})
SYMBOLS = {
    0x2212: "-", 0xB1: r"\pm", 0xD7: r"\times", 0xF7: r"\div", 0x22C5: r"\cdot", 0xB7: r"\cdot",
    0x2260: r"\neq", 0x2264: r"\leq", 0x2265: r"\geq", 0x2248: r"\approx", 0x2261: r"\equiv",
    0x221E: r"\infty", 0x2192: r"\rightarrow", 0x2190: r"\leftarrow", 0x2194: r"\leftrightarrow",
    0x21D2: r"\Rightarrow", 0x21D0: r"\Leftarrow", 0x21D4: r"\Leftrightarrow",
    0x2208: r"\in", 0x2209: r"\notin", 0x2282: r"\subset", 0x2283: r"\supset", 0x2286: r"\subseteq",
    0x2287: r"\supseteq", 0x222A: r"\cup", 0x2229: r"\cap", 0x2205: r"\emptyset",
    0x2220: r"\angle", 0x22A5: r"\perp", 0x2225: r"\parallel", 0x2200: r"\forall", 0x2203: r"\exists",
    0x2026: r"\ldots", 0x22EF: r"\cdots", 0x2202: r"\partial", 0x2234: r"\therefore", 0x25B3: r"\triangle",
    0x0025: r"\%", 0x2032: "'",
}
ASCII_OK = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-=<>()[]|,.;:!?/'")
FUNCTIONS = {
    "sin", "cos", "tan", "cot", "sec", "csc", "log", "ln", "lg", "exp", "max", "min", "sup", "inf", "arcsin",
    "arccos", "arctan", "sinh", "cosh", "tanh", "det", "gcd", "lim", "dim", "ker", "deg", "arg",
}
# Dấu cách thường và các dấu cách riêng của MathType (vùng U+EF00).
SPACES = {0x20: r"\ ", 0xA0: r"\ ", 0x2009: r"\,", 0x200A: r"\,", 0x2002: r"\ ", 0x2003: r"\quad "}
SPACES.update(dict.fromkeys(range(61184, 61193), r"\,"))
# Ký tự chỉ nhận ở đúng kiểu chữ đã gặp trong đề thật. Mỗi ký tự là một tính năng riêng: chỉ ký tự nào có công
# thức thật khớp LaTeX của MathType mới được tin cậy (ℝ, \, { } khớp "\mathbb{R} \backslash\{-2\}").
TYPEFACE_CHARS = {
    (FN_MTEXTRA, 0x211D): (r"\mathbb{R}", "mathbb:R"),
    (FN_MTEXTRA, 0x2115): (r"\mathbb{N}", "mathbb:N"),
    (FN_MTEXTRA, 0x2124): (r"\mathbb{Z}", "mathbb:Z"),
    (FN_MTEXTRA, 0x2218): (r"\circ", "circ"),  # đề thật: luôn nằm một mình trong chỉ số trên (60^∘)
    (FN_SYMBOL, 0xB0): (r"^{\circ}", "degree"),  # dấu độ viết liền sau số (30°)
    (FN_FUNCTION, 0x5C): (r"\backslash", "backslash"),
    (FN_FUNCTION, 0x7B): (r"\{", "brace-char"),
    (FN_FUNCTION, 0x7D): (r"\}", "brace-char"),
}
DEGREE = (FN_SYMBOL, 0xB0)
VEC_BY_VARIATION = {1: r"\overleftarrow", 2: r"\overrightarrow", 3: r"\overleftrightarrow"}
# Viền chữ (embellishment) trên MỘT ký tự: mã -> (lệnh, tên tính năng)
EMBELLS = {
    11: (r"\overrightarrow", "embell:rarrow"),
    17: (r"\bar", "embell:bar"),
    12: (r"\overleftarrow", "embell:larrow"),
    9: (r"\hat", "embell:hat"),
    8: (r"\tilde", "embell:tilde"),
    2: (r"\dot", "embell:dot"),
    3: (r"\ddot", "embell:ddot"),
}
PRIMES = {5: "'", 6: "''", 18: "'''"}
# Đề thật có ' và '' (đã so với ảnh gốc); ''' chưa gặp nên gắn cờ riêng.
PRIME_FEATURE = {5: "embell:prime", 6: "embell:prime", 18: "embell:prime3"}
# Ký tự ngoặc thật trong mẫu ngoặc (kiểu EXPAND). U+EC07/EC08 là thanh dọc riêng của MathType.
FENCE_GLYPHS = {
    0x28: "(", 0x29: ")", 0x5B: "[", 0x5D: "]", 0x7B: r"\{", 0x7D: r"\}", 0x7C: "|",
    0xEC07: "|", 0xEC08: "|", 0x2016: r"\|", 0x2329: r"\langle", 0x232A: r"\rangle",
    0x27E8: r"\langle", 0x27E9: r"\rangle", 0x230A: r"\lfloor", 0x230B: r"\rfloor", 0x2308: r"\lceil", 0x2309: r"\rceil",
}
FENCE_FEATURE = {TM_PAREN: "fence:paren", TM_BRACK: "fence:brack", TM_BRACE: "fence:brace", TM_BAR: "fence:bar",
                 TM_DBAR: "fence:dbar", TM_ANGLE: "fence:angle", TM_FLOOR: "fence:floor", TM_CEILING: "fence:ceil",
                 TM_INTERVAL: "fence:interval"}


@dataclass
class Decoded:
    latex: str
    features: set[str] = field(default_factory=set)

    @property
    def unverified(self) -> set[str]:
        return self.features - VERIFIED_FEATURES


class _Translator:
    def __init__(self) -> None:
        self.features: set[str] = set()

    # ----- ký tự -----
    def char(self, node: Node) -> str:
        tf, code = node.typeface, node.code
        if code in SPACES and tf in (FN_SPACE, FN_TEXT, FN_MTEXTRA, FN_VARIABLE, FN_FUNCTION, FN_SYMBOL, FN_NUMBER):
            self.features.add("space")
            return SPACES[code]
        if (tf, code) in TYPEFACE_CHARS:
            latex, feature = TYPEFACE_CHARS[(tf, code)]
            self.features.add(feature)
            return latex
        if tf in (FN_LCGREEK, FN_UCGREEK) and code in SYMBOLS:
            self.features.add("symbol")  # MathType đôi khi đặt ∞ trong kiểu chữ Hy Lạp
            return SYMBOLS[code]
        if tf in (FN_LCGREEK, FN_UCGREEK):
            if code not in GREEK:
                raise UnsupportedFormula(f"Chữ Hy Lạp chưa hỗ trợ: U+{code:04X}.")
            self.features.add("greek:variant" if code in GREEK_VARIANTS else "greek")
            return GREEK[code]
        if code in SYMBOLS and tf in (FN_SYMBOL, FN_VARIABLE, FN_FUNCTION, FN_NUMBER, FN_MTEXTRA, FN_TEXT):
            self.features.add("symbol")
            return SYMBOLS[code]
        if code < 128 and chr(code) in ASCII_OK and tf in (FN_TEXT, FN_FUNCTION, FN_VARIABLE, FN_SYMBOL, FN_NUMBER):
            self.features.add("char")
            return chr(code)
        raise UnsupportedFormula(f"Ký tự chưa hỗ trợ: kiểu {tf}, mã U+{code:04X}.")

    def embellished(self, node: Node) -> str:
        if node.embells and (node.typeface, node.code) == DEGREE:
            raise UnsupportedFormula("Dấu độ có viền chữ.")
        base = self.char(node)
        for embell in node.embells:
            if embell in EMBELLS:
                macro, feature = EMBELLS[embell]
                self.features.add(feature)
                base = f"{macro}{{{base}}}"
            elif embell in PRIMES:
                self.features.add(PRIME_FEATURE[embell])
                base = base + PRIMES[embell]
            else:
                raise UnsupportedFormula(f"Viền chữ chưa hỗ trợ: {embell}.")
        return base

    # ----- dòng -----
    def items(self, children: list[Node]) -> str:
        parts: list[str] = []
        i = 0
        while i < len(children):
            node = children[i]
            if self._is_text(node):
                j, text = i, ""
                while j < len(children) and self._is_text(children[j]):
                    text += chr(children[j].code)
                    j += 1
                self.features.add("text")
                parts.append(r"\text{" + text + "}")
                i = j
                continue
            if self._is_function_letter(node):
                j, word = i, ""
                while j < len(children) and self._is_function_letter(children[j]):
                    word += chr(children[j].code)
                    j += 1
                self.features.add("function")
                parts.append("\\" + word if word in FUNCTIONS else r"\mathrm{" + word + "}")
                i = j
                continue
            if (node.kind, node.typeface, node.code) == ("CHAR", *DEGREE) and i > 0:
                prev = children[i - 1]
                if prev.kind == "TMPL" and prev.selector in (TM_SUB, TM_SUP):
                    raise UnsupportedFormula("Dấu độ ngay sau chỉ số.")
            parts.append(self.node(node))
            i += 1
        return _join(parts)

    @staticmethod
    def _is_lone_degree(line: Node) -> bool:
        return (
            len(line.children) == 1 and line.children[0].kind == "CHAR" and not line.children[0].embells
            and (line.children[0].typeface, line.children[0].code) == DEGREE
        )

    @staticmethod
    def _is_text(node: Node) -> bool:
        return (
            node.kind == "CHAR" and node.typeface == FN_TEXT and node.code < 128 and not node.embells
            and chr(node.code) not in "\\{}$&#^_%~" and node.code >= 0x21
        )

    @staticmethod
    def _is_function_letter(node: Node) -> bool:
        return node.kind == "CHAR" and node.typeface == FN_FUNCTION and node.code < 128 and chr(node.code).isalpha() and not node.embells

    def line(self, node: Node) -> str:
        if node.kind == "PILE":
            raise UnsupportedFormula("Khối nhiều dòng ở vị trí chưa hỗ trợ.")
        if node.kind != "LINE":
            raise MtefError("Ngăn của mẫu không phải một dòng.")
        if node.ruler:
            self.features.add("ruler")
        return self.items(node.children)

    def node(self, node: Node) -> str:
        if node.kind == "CHAR":
            return self.embellished(node)
        if node.kind == "LINE":
            return self.line(node)
        if node.kind == "TMPL":
            return self.template(node)
        if node.kind == "PILE":
            return r"\begin{array}{l} " + self.pile_rows(node) + r" \end{array}"
        raise UnsupportedFormula(f"Nút {node.kind} chưa hỗ trợ.")

    def pile_rows(self, node: Node) -> str:
        """Các dòng của khối nhiều dòng (PILE). Đề thật chỉ có khối căn trái, mọi dòng đều có nội dung."""
        if node.halign != 1 or not node.children:
            raise UnsupportedFormula(f"Khối nhiều dòng chưa hỗ trợ (căn {node.halign}).")
        rows = []
        for k in node.children:
            if k.kind != "LINE" or k.null:
                raise UnsupportedFormula("Khối nhiều dòng có dòng lạ.")
            rows.append(self.line(k))
        self.features.add("pile")
        if node.ruler:
            self.features.add("ruler")
        return r" \\ ".join(rows)

    # ----- mẫu -----
    def template(self, node: Node) -> str:
        sel, var, kids = node.selector, node.variation, node.children
        if sel == TM_VEC:
            macro = VEC_BY_VARIATION.get(var)
            if macro is None or not kids or kids[0].kind != "LINE":
                raise UnsupportedFormula(f"Mẫu vectơ chưa hỗ trợ (biến thể {var}).")
            self.features.add("vec")
            return f"{macro}{{{self.line(kids[0])}}}"
        if sel == TM_HAT:
            hat = kids[1] if len(kids) == 2 else None
            if (
                var != 0 or hat is None or kids[0].kind != "LINE" or kids[0].null
                or hat.kind != "CHAR" or hat.typeface != FN_EXPAND or hat.code != 0x302 or hat.embells
            ):
                raise UnsupportedFormula(f"Mũ chưa hỗ trợ (biến thể {var}).")
            inner = kids[0]
            # Đã đối chiếu: mũ trên nhiều ký tự (\widehat{BAC}). Mũ trên một ký tự chưa có công thức thật.
            if len(inner.children) == 1:
                self.features.add("hat:single")
                return rf"\hat{{{self.line(inner)}}}"
            self.features.add("hat")
            return rf"\widehat{{{self.line(inner)}}}"
        if sel == TM_FRACT:
            if var != 0 or len(kids) != 2 or any(k.kind != "LINE" for k in kids):
                raise UnsupportedFormula(f"Phân số chưa hỗ trợ (biến thể {var}).")
            self.features.add("frac")
            return rf"\frac{{{self.line(kids[0])}}}{{{self.line(kids[1])}}}"
        if sel == TM_ROOT:
            if var == 0 and kids and kids[0].kind == "LINE" and (len(kids) == 1 or (len(kids) == 2 and kids[1].kind == "LINE" and kids[1].null)):
                self.features.add("sqrt")
                return rf"\sqrt{{{self.line(kids[0])}}}"
            if var == 1 and len(kids) == 2 and all(k.kind == "LINE" and not k.null for k in kids):
                self.features.add("nthroot")
                return rf"\sqrt[{self.line(kids[1])}]{{{self.line(kids[0])}}}"
            raise UnsupportedFormula(f"Căn chưa hỗ trợ (biến thể {var}).")
        if sel in (TM_SUB, TM_SUP):
            if len(kids) != 2 or any(k.kind != "LINE" for k in kids):
                raise UnsupportedFormula("Chỉ số có thành phần lạ.")
            # Mẫu có hai ngăn: chỉ số dưới rồi chỉ số trên; ngăn không dùng là dòng rỗng.
            live, empty = (kids[0], kids[1]) if sel == TM_SUB else (kids[1], kids[0])
            if live.null or not empty.null:
                raise UnsupportedFormula("Chỉ số không đúng ngăn.")
            self.features.add("sub" if sel == TM_SUB else "sup")
            if sel == TM_SUP and self._is_lone_degree(live):
                self.features.add("degree")
                return r"^{\circ}"  # 30^{°}: không viết thành chỉ số kép ^{^{\circ}}
            return ("_" if sel == TM_SUB else "^") + "{" + self.line(live) + "}"
        if sel == TM_LIM:
            # đã kiểm chứng: biến thể 16 = "lim" có cận dưới, không có cận trên
            if var != 16 or len(kids) != 3 or any(k.kind != "LINE" for k in kids) or not kids[2].null:
                raise UnsupportedFormula(f"Giới hạn chưa hỗ trợ (biến thể {var}).")
            word = "".join(chr(c.code) for c in kids[0].children if c.kind == "CHAR")
            if word not in FUNCTIONS or len(word) != len(kids[0].children):
                raise UnsupportedFormula(f"Toán tử giới hạn lạ: {word!r}.")
            self.features.add("lim")
            return "\\" + word + "_{" + self.line(kids[1]) + "}"
        if sel in FENCE_FEATURE:
            return self.fence(node)
        if sel in (TM_OBAR, TM_UBAR) and var == 0 and kids and kids[0].kind == "LINE":
            self.features.add("overbar" if sel == TM_OBAR else "underbar")
            return (r"\overline" if sel == TM_OBAR else r"\underline") + "{" + self.line(kids[0]) + "}"
        raise UnsupportedFormula(f"Mẫu chưa hỗ trợ: loại {node.selector}, biến thể {var}.")

    def fence(self, node: Node) -> str:
        """Ngoặc lấy từ chính ký tự ngoặc trong mẫu, không suy từ loại mẫu."""
        kids = node.children
        if not kids or kids[0].kind not in ("LINE", "PILE") or kids[0].null:
            raise UnsupportedFormula("Ngoặc không có nội dung.")
        glyphs = []
        for k in kids[1:]:
            if k.kind != "CHAR" or k.typeface != FN_EXPAND or k.code not in FENCE_GLYPHS or k.embells:
                raise UnsupportedFormula(f"Ký tự ngoặc lạ trong mẫu {node.selector}.")
            glyphs.append(FENCE_GLYPHS[k.code])
        side = node.variation & 0x03
        if len(glyphs) == 2:
            left, right = glyphs
        elif len(glyphs) == 1 and side == 1:
            left, right = glyphs[0], "."
        elif len(glyphs) == 1 and side == 2:
            left, right = ".", glyphs[0]
        else:
            raise UnsupportedFormula(f"Ngoặc chưa hỗ trợ (biến thể {node.variation}).")
        content = kids[0]
        if content.kind == "PILE" and node.selector == TM_BRACE and (left, right) == (r"\{", "."):
            self.features.add("cases")  # hệ phương trình: ngoặc nhọn trái bọc khối nhiều dòng
            return r"\begin{cases} " + self.pile_rows(content) + r" \end{cases}"
        self.features.add(FENCE_FEATURE[node.selector])
        if "." in (left, right):
            self.features.add("fence:onesided")  # đã đối chiếu chỉ có ngoặc hai bên
        return rf"\left{left} {self.node(content)} \right{right}"


def _join(parts: list[str]) -> str:
    """Nối các mảnh LaTeX, thêm dấu cách sau lệnh chữ cái khi mảnh kế tiếp bắt đầu bằng chữ cái."""
    out = ""
    for part in parts:
        if not part:
            continue
        if out and re.search(r"\\[A-Za-z]+$", out) and re.match(r"[A-Za-z]", part):
            out += " "
        out += part
    return out


def decode(stream: bytes) -> Decoded:
    """Giải luồng "Equation Native" thành LaTeX. Ném MtefError (hỏng) hoặc UnsupportedFormula (chưa hỗ trợ)."""
    header, root = parse(stream)
    if header.colored:
        raise UnsupportedFormula("Công thức có màu; màu sẽ mất nếu đổi sang LaTeX.")
    if len(root.children) != 1 or root.children[0].kind not in ("LINE", "PILE"):
        raise UnsupportedFormula("Thân công thức không phải một dòng hay một khối nhiều dòng.")
    t = _Translator()
    # Bỏ dấu cách ở cuối. strip() thường cắt "\ " còn "\" lẻ, KaTeX báo lỗi (đề thật: "=\overrightarrow{0}\ ").
    latex = re.sub(r"(?:\\ |\s)+$", "", t.node(root.children[0])).lstrip()
    if not latex or latex.count("{") - latex.count(r"\{") != latex.count("}") - latex.count(r"\}"):
        raise MtefError("LaTeX sinh ra không cân bằng.")
    return Decoded(latex=latex, features=t.features)
