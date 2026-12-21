"""Đọc đáp án từ chữ (lời giải, dòng "Đáp án: ..."). Dùng chung cho bộ đọc DOCX và PDF.

Chỉ đề xuất khi chắc chắn, vì bộ chấm so khớp số: "9." hay "1,6m" mà để nguyên thì học sinh ghi đúng "9", "1,6"
vẫn bị 0 điểm (đã gặp trên đề thật của cô, ngày 26/11/2026).
"""

from __future__ import annotations

import re
import unicodedata

# Đơn vị phải bắt đầu bằng chữ cái, % hoặc °. Dấu câu sau số không phải đơn vị: "8, 64" là số bị tách chứ
# không phải số 8 kèm đơn vị ", 64" (đã gặp ở PDF Lê Thánh Tông: trước đây gợi ý 8 thay vì 8,64).
RE_NUMBER_WITH_UNIT = re.compile(r"^([+-]?\d+(?:[.,]\d+)?)\s*([^\W\d_%°]\S*.*|[%°].*)?$")
# Chỉ bỏ hậu tố đã biết là đơn vị. Giữ lỗi để cô duyệt nếu hậu tố có thể chứa phương án khác hoặc một biểu thức.
RE_SHORT_ANSWER_UNIT = re.compile(
    r"(?:%|°[CF]?|(?:mm|cm|dm|m|km)(?:\^?[23]|[²³])?|(?:m|km)/(?:s|h)|mm/s|cm/s|m/s[²2]"
    r"|mg|g|kg|l|L|ml|mL|N|Pa|kPa|J|kJ|W|kW|V|A|Hz|mol|s|ms|h"
    r"|(?i:đồng|nghìn đồng|triệu đồng|tỷ đồng|mét|giây|phút|giờ|ngày|tấn|tạ|lít|hải lí|hải lý))"
)
RE_SPLIT_DECIMAL = re.compile(r"(\d)\s*([.,])\s+(\d)|(\d)\s+([.,])\s*(\d)")
RE_SHORT_ANSWER = re.compile(r"^\s*(?:Đáp\s*số|ĐS|Đáp\s*án|Kết\s*quả)\s*[:.]\s*(.+)$", re.IGNORECASE)
# Trong lời giải PDF, "Đáp số: 67." hay đứng cuối một dòng tính toán. Lấy lần xuất hiện cuối cùng trên dòng.
RE_SHORT_ANSWER_ANYWHERE = re.compile(r"(?:Đáp\s*số|ĐS|Đáp\s*án|Kết\s*quả)\s*[:.]\s*([^:]+)$", re.IGNORECASE)
# Trong khối lời giải, đáp số còn được ghi "Trả lời: 0" hoặc thiếu dấu hai chấm "Đáp số 4" (đề thật 6802, 9d3e).
# Chỉ dùng trong lời giải: ở phần đề, "Trả lời: ……" là chỗ trống cho học sinh. Dạng thiếu dấu chỉ nhận khi ngay sau
# là số hoặc công thức (, ký tự giữ chỗ công thức của bộ đọc Word), để "Kết quả 3 lần đo" không thành đáp số.
# Đề 8 có ba dòng gõ nhầm "Đán án:". Chỉ nhận trong lời giải, có dấu hai chấm.
RE_SOLUTION_SHORT_ANSWER = re.compile(
    r"^\s*(?:Đán\s+án\s*:|(?:Đáp\s*số|ĐS|Đáp\s*án|Trả\s*lời|Kết\s*quả)\s*[:.]|(?:Đáp\s*số|ĐS|Đáp\s*án)\s+(?=[+\-−]?\d|))\s*(.+)$",
    re.IGNORECASE,
)
RE_CHOSEN = re.compile(r"(?:Chọn|Đáp án)\s*[:.]?\s*([A-D])\b")
# Kết luận từng ý trong lời giải câu đúng/sai: "a) Sai", "b) Đúng :", "c. ĐÚNG".
# Viết tắt Đ/S chỉ được nhận khi đứng riêng (hết dòng hoặc ngay trước dấu câu), để "a) S = 5" không bị nhầm.
RE_TF_VERDICT = re.compile(
    r"^\s*\(?([a-d])\s*[).]\s*[:\-–]?\s*(?:(Đúng|Sai)\b(?!\s*số\b)|(Đ|S)(?=\s*(?:$|[:.,;|])))",
    re.IGNORECASE,
)
# Bảng/dòng đáp án trắc nghiệm: "1.B 2.C 3.A", "1-B; 2-C", "1B 2C".
RE_KEY_PAIR = re.compile(r"(?<![\d\w])(\d{1,2})\s*[.\-:)]?\s*([A-D])(?![\w])", re.IGNORECASE)


def verdict_value(word: str) -> bool:
    return word.strip().lower() in ("đúng", "đ")


def tf_verdict(text: str) -> tuple[str, bool] | None:
    """(ý, đúng?) nếu dòng là kết luận một ý đúng/sai: "a) Sai", "b) Đ", "(c) ĐÚNG"."""
    match = RE_TF_VERDICT.match(text)
    if match is None:
        return None
    return match.group(1).lower(), verdict_value(match.group(2) or match.group(3))


# Kết luận "ý) Đúng/Sai" nằm giữa dòng lời giải: "Đáp án: a) Đúng", "Vậy mệnh đề b) sai.", "a) Đ  b) S  c) Đ  d) S".
# Nhãn phải là chữ thường có ngoặc đóng; "a) sai số" không phải kết luận.
RE_TF_VERDICT_ANYWHERE = re.compile(
    r"(?<![\w(])\(?((?-i:[a-d]))\s*\)\s*[:\-–]?\s*"
    r"(?:(Đúng|Sai)\b(?!\s*số)|(Đ|S)(?=\s*(?:$|[:.,;|]|\(?(?-i:[a-d])\s*\))))",
    re.IGNORECASE,
)
# Kết luận đứng cuối dòng lời giải của ý đang xét: "Suy ra mệnh đề Đúng.", "Chọn Sai.", "⇒ b đúng", "… . Đúng" hoặc
# cả dòng chỉ là "Sai". Chữ đứng ngay trước phải là dấu hiệu kết luận, để "(luôn đúng)" hay "không đúng" không bị đọc
# thành kết luận (bỏ sót thì cô điền, đọc sai thì nguy hiểm hơn).
RE_TF_CONCLUSION = re.compile(
    r"(?:^|[.,:;⇒→]|=>|\b(?:m[ệê]nh\s*đề|khẳng\s*định|phát\s*biểu|ý|chọn|(?-i:[a-d])\s*\)?))"
    r"\s*(?:\(?(?-i:[a-d])\s*\)\s*)?(?:là\s+)?(Đúng|Sai)\s*[.!;]*\s*$",
    re.IGNORECASE,
)
# Dòng lời giải mở đầu bằng nhãn ý: "a) Ta có …", "b. Gọi …", "(c) …". "a.b = 0" (tích vô hướng) không phải nhãn.
RE_TF_LABEL = re.compile(r"^\s*\(?((?-i:[a-d]))\s*(?:\)|\.(?![a-z0-9]))")


def tf_verdicts(text: str) -> list[tuple[str, bool]]:
    """Mọi kết luận "ý) Đúng/Sai" trong một dòng lời giải, theo thứ tự: đầu dòng ("a) Sai", "c. ĐÚNG") rồi giữa dòng."""
    text = unicodedata.normalize("NFC", text)
    found: list[tuple[str, bool]] = []
    start = 0
    head = RE_TF_VERDICT.match(text)
    if head is not None:
        found.append((head.group(1).lower(), verdict_value(head.group(2) or head.group(3))))
        start = head.end()
    for match in RE_TF_VERDICT_ANYWHERE.finditer(text, start):
        found.append((match.group(1), verdict_value(match.group(2) or match.group(3))))
    return found


def tf_conclusion(text: str) -> bool | None:
    """Kết luận đúng/sai đứng cuối dòng ("Suy ra mệnh đề Đúng.", "Chọn Sai."), chưa biết của ý nào. Không có thì None."""
    match = RE_TF_CONCLUSION.search(unicodedata.normalize("NFC", text))
    return verdict_value(match.group(1)) if match else None


def statement_label(text: str) -> str | None:
    """Nhãn ý ở đầu dòng lời giải ("a) Ta có", "b. Gọi"), để gán kết luận ở các dòng sau cho đúng ý."""
    match = RE_TF_LABEL.match(text)
    return match.group(1) if match else None


# Cả dòng phải chỉ gồm các cặp số-chữ (có thể có chữ "Đáp án" đứng đầu). Nếu chỉ tìm cặp trong dòng, dòng
# phương án "A. 1   B. 2   C. 3   D. 4" sẽ bị đọc nhầm thành "1-B, 2-C, 3-D" và mất phương án (đã tái hiện).
RE_KEY_LINE = re.compile(
    r"^\s*(?:(?:BẢNG\s+)?ĐÁP\s+ÁN\s*[:.]?\s*)?(?:\d{1,2}\s*[.\-:)]?\s*[A-D]\s*[,;|]?\s*){3,}$",
    re.IGNORECASE,
)


def answer_key_pairs(text: str) -> dict[int, str]:
    """Các cặp (số câu, phương án) nếu cả dòng là một dòng bảng đáp án ("1.B 2.C 3.A"), ngược lại rỗng."""
    if not RE_KEY_LINE.match(text):
        return {}
    return {int(n): letter.upper() for n, letter in RE_KEY_PAIR.findall(text)}


def short_answer_value(raw: str) -> tuple[str | None, str | None, str]:
    """(giá trị, mã cờ, lời nhắn) từ phần chữ sau "Đáp án:". Giá trị None nghĩa là để cô nhập tay."""
    text = " ".join(raw.split()).strip().rstrip(".;,:").strip()
    text = RE_SPLIT_DECIMAL.sub(lambda m: "".join(g for g in m.groups() if g), text)
    if not text:
        return None, None, ""
    match = RE_NUMBER_WITH_UNIT.match(text)
    if match is None:
        return None, "answer_not_numeric", f"Đáp số \"{text[:40]}\" không phải một số; cô kiểm và nhập tay."
    number, unit = match.group(1), (match.group(2) or "").strip()
    if unit and not RE_SHORT_ANSWER_UNIT.fullmatch(unit):
        return None, "answer_not_numeric", f"Đáp số \"{text[:40]}\" có phần sau số chưa xác định; cô kiểm và nhập tay."
    if unit:
        return number, "answer_unit_removed", f"Đã bỏ phần \"{unit[:20]}\" sau đáp số {number}; học sinh chỉ ghi số."
    return number, None, ""
