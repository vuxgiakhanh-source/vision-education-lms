"""Đọc đáp án từ chữ (lời giải, dòng "Đáp án: ..."). Dùng chung cho bộ đọc DOCX và PDF.

Chỉ đề xuất khi chắc chắn, vì bộ chấm so khớp số: "9." hay "1,6m" mà để nguyên thì học sinh ghi đúng "9", "1,6"
vẫn bị 0 điểm (đã gặp trên đề thật của cô, ngày 26/11/2026).
"""

from __future__ import annotations

import re

# Đơn vị phải bắt đầu bằng chữ cái, % hoặc °. Dấu câu sau số không phải đơn vị: "8, 64" là số bị tách chứ
# không phải số 8 kèm đơn vị ", 64" (đã gặp ở PDF Lê Thánh Tông: trước đây gợi ý 8 thay vì 8,64).
RE_NUMBER_WITH_UNIT = re.compile(r"^([+-]?\d+(?:[.,]\d+)?)\s*([^\W\d_%°]\S*.*|[%°].*)?$")
RE_SPLIT_DECIMAL = re.compile(r"(\d)\s*([.,])\s+(\d)|(\d)\s+([.,])\s*(\d)")
RE_SHORT_ANSWER = re.compile(r"^\s*(?:Đáp\s*số|ĐS|Đáp\s*án|Kết\s*quả)\s*[:.]\s*(.+)$", re.IGNORECASE)
# Trong lời giải PDF, "Đáp số: 67." hay đứng cuối một dòng tính toán. Lấy lần xuất hiện cuối cùng trên dòng.
RE_SHORT_ANSWER_ANYWHERE = re.compile(r"(?:Đáp\s*số|ĐS|Đáp\s*án|Kết\s*quả)\s*[:.]\s*([^:]+)$", re.IGNORECASE)
RE_CHOSEN = re.compile(r"(?:Chọn|Đáp án)\s*[:.]?\s*([A-D])\b")
# Kết luận từng ý trong lời giải câu đúng/sai: "a) Sai", "b) Đúng :", "c. ĐÚNG".
# Viết tắt Đ/S chỉ được nhận khi đứng riêng (hết dòng hoặc ngay trước dấu câu), để "a) S = 5" không bị nhầm.
RE_TF_VERDICT = re.compile(
    r"^\s*\(?([a-d])\s*[).]\s*[:\-–]?\s*(?:(Đúng|Sai)\b|(Đ|S)(?=\s*(?:$|[:.,;|])))",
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
    if unit and re.search(r"[+=−*]|(?<!\^)-\s*\d", unit):
        return None, "answer_not_numeric", f"Đáp số \"{text[:40]}\" có biểu thức; cô kiểm và nhập tay."
    if unit:
        return number, "answer_unit_removed", f"Đã bỏ phần \"{unit[:20]}\" sau đáp số {number}; học sinh chỉ ghi số."
    return number, None, ""
