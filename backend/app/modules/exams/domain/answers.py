"""Kiểm hình dạng bài làm trình duyệt gửi lên. Hàm thuần.

Bài làm là {mã câu: giá trị}. Giá trị là chuỗi (trắc nghiệm, trả lời ngắn) hoặc {mã ý: true/false} (đúng/sai).
Từ chối ngay dữ liệu sai kiểu thay vì lưu rồi chấm 0 điểm âm thầm: ví dụ "true" dạng chuỗi ở câu đúng/sai
trước đây được lưu và bị chấm sai vì bộ chấm chỉ nhận giá trị bool.
"""

from __future__ import annotations

from typing import Any

from .exceptions import InvalidAnswers

MAX_QUESTIONS = 300
MAX_KEY_LENGTH = 40
MAX_TEXT_LENGTH = 200
MAX_STATEMENTS = 8


def validate_answers(answers: Any) -> dict[str, Any]:
    if not isinstance(answers, dict):
        raise InvalidAnswers("Bài làm phải là một bảng mã câu và đáp án.")
    if len(answers) > MAX_QUESTIONS:
        raise InvalidAnswers(f"Bài làm có quá {MAX_QUESTIONS} câu.")
    for key, value in answers.items():
        if not isinstance(key, str) or not key or len(key) > MAX_KEY_LENGTH:
            raise InvalidAnswers("Mã câu không hợp lệ.")
        if isinstance(value, str):
            if len(value) > MAX_TEXT_LENGTH:
                raise InvalidAnswers(f"Đáp án câu {key} quá dài.")
        elif isinstance(value, dict):
            if len(value) > MAX_STATEMENTS:
                raise InvalidAnswers(f"Câu {key} có quá nhiều ý.")
            for label, choice in value.items():
                if not isinstance(label, str) or not label or len(label) > MAX_KEY_LENGTH:
                    raise InvalidAnswers(f"Ý của câu {key} không hợp lệ.")
                if not isinstance(choice, bool):
                    raise InvalidAnswers(f"Ý {label} của câu {key} phải là đúng hoặc sai.")
        else:
            raise InvalidAnswers(f"Đáp án câu {key} không đúng kiểu.")
    return answers


def validate_progress_item(current_item: str | None, item_ms: dict[str, int] | None) -> None:
    if current_item is not None and (not isinstance(current_item, str) or len(current_item) > MAX_KEY_LENGTH):
        raise InvalidAnswers("Mã câu đang làm không hợp lệ.")
    if item_ms is None:
        return
    if not isinstance(item_ms, dict) or len(item_ms) > MAX_QUESTIONS:
        raise InvalidAnswers("Thời gian theo câu không hợp lệ.")
    for key, value in item_ms.items():
        if not isinstance(key, str) or len(key) > MAX_KEY_LENGTH or isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise InvalidAnswers("Thời gian theo câu không hợp lệ.")
