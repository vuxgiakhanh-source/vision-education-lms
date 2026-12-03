"""Nhận loại phần và ranh giới đề từ tiêu đề. Dùng chung cho bộ đọc DOCX và PDF.

Thứ tự kiểm quan trọng: tiêu đề đề thi THPT thường có chữ "trắc nghiệm" ở cả ba phần ("Câu trắc nghiệm đúng sai",
"Câu hỏi trắc nghiệm điền đáp án", "Câu trắc nghiệm trả lời ngắn"), nên phải nhận đúng/sai và trả lời ngắn trước,
"trắc nghiệm" chỉ là dấu hiệu cuối cùng của phần nhiều phương án.

Các ca đã gặp trên đề thật (ca hồi quy trong tests/test_exam_readers.py):
- "Phần III. Câu hỏi trắc nghiệm điền đáp án."                     -> trả lời ngắn (trước đây bị xếp trắc nghiệm)
- "PHẦN II. Thí sinh trả lời từ câu 1 đến câu 4. Trong mỗi ý (a)..." -> đúng/sai (trước đây không nhận ra)
"""

from __future__ import annotations

import re
import unicodedata

RE_EXAM_HEADING = re.compile(r"^\s*(?:ĐỀ|Đề)\s*(?:SỐ|số)?\s*(\d+)\b")
# Tiêu đề đề viết hoa nằm giữa dòng tên khối/đợt: "2K9-ĐỀ 1-ÔN THI GIỮA KÌ I", "2K9-ĐÁP ÁN-ĐỀ 2-...".
# Chỉ nhận chữ hoa "ĐỀ" đứng sau đầu dòng hoặc dấu ngăn cách, để câu có chữ "đề" thường không bị nhầm.
RE_EXAM_TITLE = re.compile(r"(?:^|[\s\-–—_:.,])ĐỀ\s*(?:SỐ\s*)?(\d+)\b")
RE_EXAM_CODE = re.compile(r"MÃ\s*ĐỀ", re.IGNORECASE)
# "Mã đề 102", "MÃ ĐỀ THI: 0101": các mã đề trộn của cùng một bài chỉ khác nhau ở số này (tệp Mã đề 101/102/104).
RE_EXAM_CODE_VALUE = re.compile(r"M[ÃA]\s*ĐỀ(?:\s*THI)?(?:\s*SỐ)?\s*[:.]?\s*(\d{2,6})\b", re.IGNORECASE)
MAX_HEADING_CHARS = 120


def exam_heading_number(line: str) -> int | None:
    """Số đề nếu dòng là tiêu đề đề ("ĐỀ 2", "2K9-ĐỀ 1-ÔN THI..."); "Mã đề 101" hay dòng dài thì None.

    Bộ đọc chỉ mở đề mới khi số đề khác đề đang đọc: tiêu đề lặp ở đầu mỗi trang PDF hay dòng
    "HƯỚNG DẪN GIẢI ĐỀ 1" sau đề 1 không được tách thành đề khác.
    """
    text = unicodedata.normalize("NFC", line).strip()
    if not text or len(text) >= MAX_HEADING_CHARS or RE_EXAM_CODE.search(text):
        return None
    match = RE_EXAM_HEADING.match(text) or RE_EXAM_TITLE.search(text)
    return int(match.group(1)) if match else None


def exam_code(line: str) -> str | None:
    """Mã đề ghi ở đầu đề ("Mã đề 102" -> "102"); không có thì None."""
    match = RE_EXAM_CODE_VALUE.search(unicodedata.normalize("NFC", line))
    return match.group(1) if match else None

_TRUE_FALSE = (
    "đúng sai", "đúng/sai", "đúng - sai", "đúng – sai", "đúng hoặc sai", "chọn đúng hoặc sai",
    "mỗi ý a)", "mỗi ý (a)", "ý a), b)", "ý (a), (b)",
)
_SHORT_ANSWER = ("trả lời ngắn", "điền đáp án", "điền kết quả", "điền số", "tự điền", "trả lời ngắn gọn")
_MULTIPLE_CHOICE = ("nhiều phương án", "lựa chọn", "một phương án", "trắc nghiệm")


RE_SECTION = re.compile(r"^\s*PH[ẦA]N\s+([IVX]+|\d+)\b", re.IGNORECASE)
# "PHẦN I" lặp lại khi đề hiện tại đã có câu: tệp gộp nhiều đề mà thiếu tiêu đề "ĐỀ n".
RE_FIRST_PART = re.compile(r"^\s*PH[ẦA]N\s+(?:I|1)\b", re.IGNORECASE)
UNTITLED_SECTION = "(không có tiêu đề phần)"
INFERRED_FIRST_PART = "PHẦN I (đề không ghi tiêu đề, suy ra từ Phần II)"


def section_number(title: str) -> int | None:
    """Số thứ tự phần trong tiêu đề: "PHẦN II." -> 2, "Phần 3" -> 3. Không phải tiêu đề phần thì None."""
    match = RE_SECTION.match(unicodedata.normalize("NFC", title))
    if match is None:
        return None
    token = match.group(1).upper()
    if token.isdigit():
        return int(token)
    values = {"I": 1, "V": 5, "X": 10}
    total = 0
    for i, ch in enumerate(token):
        value = values[ch]
        total += -value if i + 1 < len(token) and values[token[i + 1]] > value else value
    return total


def infer_untitled_first_part(sections: list, exam: int, next_title: str) -> None:
    """Đề vào thẳng "Câu 1" không có tiêu đề Phần I rồi mới tới "PHẦN II": đặt lại tên phần đầu là Phần I.

    Chỉ áp dụng khi phần không tên là phần duy nhất của đề đó và tiêu đề kế là Phần II, nên không đoán bừa.
    Loại phần lấy theo loại câu nếu mọi câu cùng một loại đã nhận ra. Gắn cờ info để cô biết tên phần là suy ra.
    """
    if section_number(next_title) != 2:
        return
    own = [s for s in sections if s.exam == exam]
    if len(own) != 1 or own[0].title != UNTITLED_SECTION or not own[0].questions:
        return
    section = own[0]
    section.title = INFERRED_FIRST_PART
    kinds = {q.kind for q in section.questions}
    if section.kind == "unknown" and len(kinds) == 1 and "unknown" not in kinds:
        section.kind = kinds.pop()
    section.add_flag(
        "section_title_inferred",
        "Đề không ghi tiêu đề Phần I; đã coi các câu trước \"PHẦN II\" là Phần I. Cô kiểm lại số câu của phần.",
        "info",
    )


def is_essay_section(title: str) -> bool:
    """Phần tự luận ("PHẦN II-TỰ LUẬN"): LMS không có dạng câu tự luận (người dùng chốt 03/12/2026)."""
    return "tự luận" in " ".join(unicodedata.normalize("NFC", title).lower().split())


def section_kind(title: str) -> str:
    low = unicodedata.normalize("NFC", title).lower()
    low = " ".join(low.split())
    if any(k in low for k in _TRUE_FALSE):
        return "true_false"
    if any(k in low for k in _SHORT_ANSWER):
        return "short_answer"
    if any(k in low for k in _MULTIPLE_CHOICE):
        return "multiple_choice"
    return "unknown"
