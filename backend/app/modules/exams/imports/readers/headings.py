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

RE_EXAM_HEADING = re.compile(r"^\s*(?:ĐỀ|Đề)\s*(?:SỐ|số)?\s*\d+\b")

_TRUE_FALSE = (
    "đúng sai", "đúng/sai", "đúng - sai", "đúng – sai", "đúng hoặc sai", "chọn đúng hoặc sai",
    "mỗi ý a)", "mỗi ý (a)", "ý a), b)", "ý (a), (b)",
)
_SHORT_ANSWER = ("trả lời ngắn", "điền đáp án", "điền kết quả", "điền số", "tự điền", "trả lời ngắn gọn")
_MULTIPLE_CHOICE = ("nhiều phương án", "lựa chọn", "một phương án", "trắc nghiệm")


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
