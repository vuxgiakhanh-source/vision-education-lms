"""Test logic thuần của phòng thi: hạn nộp, biên nhận, đáp án, chấm điểm, tráo đề."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal

import pytest

from app.modules.exams.domain.answer_key import missing_questions
from app.modules.exams.domain.deadline import (
    can_enter,
    compute_deadline,
    duration_fits,
    grace_floor,
    is_within_grace,
    normalize_exam_time,
)
from app.modules.exams.domain.grading import (
    DEFAULT_SCORING,
    QuestionResult,
    grade,
    normalize_short,
    question_result,
)
from app.modules.exams.domain.receipt import (
    RECEIPT_ALPHABET,
    RECEIPT_LENGTH,
    content_digest,
    new_receipt_code,
)
from app.modules.exams.domain.scoring import clean_scale, scale_problems, suggest_scale
from app.modules.exams.domain.shuffle import (
    ShuffleItem,
    display_labels,
    options_are_shufflable,
    order_section,
)


def test_exam_time_uses_vietnam_wall_clock_and_database_precision():
    expected = datetime(2026, 12, 17, 8, 30)
    assert normalize_exam_time(datetime.fromisoformat("2026-12-17T01:30:00.999+00:00")) == expected
    assert normalize_exam_time(expected) == expected
    with pytest.raises(ValueError):
        normalize_exam_time(datetime(999, 12, 31))


def test_duration_fits_across_midnight():
    start = datetime(2026, 12, 31, 23, 30)
    end = datetime(2027, 1, 1, 0, 30)
    assert duration_fits(start, end, 60)
    assert not duration_fits(start, end, 61)
    assert not duration_fits(start, end, 0)


def at(hh: int, mm: int, ss: int = 0) -> datetime:
    return datetime(2026, 12, 1, hh, mm, ss)


# ----- hạn nộp -----
def test_on_time_entry_gets_full_duration():
    assert compute_deadline(at(8, 0), at(10, 0), 90) == at(9, 30)


def test_late_entry_is_cut_at_close_not_extended():
    # phòng 08:00-10:00, bài 90 phút, vào 08:45: hạn là 10:00, không phải 10:15
    assert compute_deadline(at(8, 45), at(10, 0), 90) == at(10, 0)


def test_can_enter_window_is_half_open():
    assert not can_enter(at(7, 59, 59), at(8, 0), at(10, 0))
    assert can_enter(at(8, 0), at(8, 0), at(10, 0))
    assert can_enter(at(9, 59, 59), at(8, 0), at(10, 0))
    assert not can_enter(at(10, 0), at(8, 0), at(10, 0))


def test_grace_accepts_up_to_deadline_plus_grace():
    deadline = at(9, 30)
    assert is_within_grace(at(9, 30, 30), deadline, 30)
    assert not is_within_grace(at(9, 30, 31), deadline, 30)


def test_grace_floor_matches_is_within_grace():
    deadline = at(9, 30)
    for now in (at(9, 30), at(9, 30, 30), at(9, 30, 31), at(9, 29)):
        assert (deadline >= grace_floor(now, 30)) == is_within_grace(now, deadline, 30)


# ----- biên nhận -----
def test_receipt_code_shape_and_alphabet():
    code = new_receipt_code()
    assert len(code) == RECEIPT_LENGTH
    assert set(code) <= set(RECEIPT_ALPHABET)
    assert not set("0O1ILU") & set(RECEIPT_ALPHABET)


def test_receipt_codes_do_not_repeat_in_practice():
    assert len({new_receipt_code() for _ in range(5000)}) == 5000


def test_digest_ignores_key_order_and_detects_change():
    a = {"q1": "A", "q2": {"a": True, "b": False}}
    b = {"q2": {"b": False, "a": True}, "q1": "A"}
    assert content_digest(a) == content_digest(b)
    assert content_digest(a) != content_digest({**a, "q1": "B"})
    assert len(content_digest(a)) == 64


def test_digest_keeps_vietnamese_text_stable():
    assert content_digest({"q": "căn bậc hai"}) == content_digest({"q": "căn bậc hai"})


# ----- khóa đáp án -----
QUESTIONS = [
    {"id": "q1", "type": "multiple_choice", "options": ["A", "B", "C", "D"]},
    {"id": "q2", "type": "true_false", "statements": ["a", "b", "c", "d"]},
    {"id": "q3", "type": "short_answer"},
]
GOOD_KEY = {
    "q1": {"type": "multiple_choice", "correct": "B"},
    "q2": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
    "q3": {"type": "short_answer", "correct": "3,5"},
}


def test_complete_key_has_nothing_missing():
    assert missing_questions(QUESTIONS, GOOD_KEY) == []


def test_missing_entry_is_reported_in_exam_order():
    key = {k: v for k, v in GOOD_KEY.items() if k != "q2"}
    assert missing_questions(QUESTIONS, key) == ["q2"]


@pytest.mark.parametrize(
    "q, entry",
    [
        ("q1", {"type": "multiple_choice", "correct": "E"}),  # không có phương án E
        ("q1", {"type": "multiple_choice", "correct": None}),
        ("q1", {"type": "true_false", "correct": "B"}),  # sai loại
        ("q2", {"type": "true_false", "correct": {"a": True}}),  # thiếu ý
        ("q2", {"type": "true_false", "correct": {"a": 1, "b": 0, "c": 1, "d": 0}}),  # không phải bool
        ("q3", {"type": "short_answer", "correct": "  "}),
        ("q3", {"type": "short_answer", "correct": []}),
    ],
)
def test_invalid_entries_count_as_missing(q, entry):
    assert missing_questions(QUESTIONS, {**GOOD_KEY, q: entry}) == [q]


def test_short_answer_accepts_list_of_spellings():
    key = {**GOOD_KEY, "q3": {"type": "short_answer", "correct": ["3,5", "7/2"]}}
    assert missing_questions(QUESTIONS, key) == []


# ----- chấm điểm -----
def test_all_correct_gets_max_score():
    answers = {"q1": "B", "q2": {"a": True, "b": False, "c": True, "d": False}, "q3": "3.5"}
    result = grade(GOOD_KEY, DEFAULT_SCORING, answers)
    assert result.score == result.max_score == Decimal("1.75")  # 0.25 + 1 + 0.5


def test_blank_and_wrong_get_zero_without_error():
    assert grade(GOOD_KEY, DEFAULT_SCORING, {}).score == 0
    wrong = grade(GOOD_KEY, DEFAULT_SCORING, {"q1": "A", "q3": "9"})
    assert wrong.score == 0


@pytest.mark.parametrize("right, points", [(0, "0"), (1, "0.1"), (2, "0.25"), (3, "0.5"), (4, "1")])
def test_true_false_scale_by_number_of_correct_statements(right, points):
    truth = ["a", "b", "c", "d"]
    given = {k: (GOOD_KEY["q2"]["correct"][k] if i < right else not GOOD_KEY["q2"]["correct"][k]) for i, k in enumerate(truth)}
    result = grade({"q2": GOOD_KEY["q2"]}, DEFAULT_SCORING, {"q2": given})
    assert result.score == Decimal(points)


def test_unanswered_statement_counts_as_wrong():
    result = grade({"q2": GOOD_KEY["q2"]}, DEFAULT_SCORING, {"q2": {"a": True, "b": False}})
    assert result.score == Decimal("0.25")  # 2 ý đúng


def test_unknown_question_ids_in_answers_are_ignored():
    result = grade(GOOD_KEY, DEFAULT_SCORING, {"zzz": "A", "q1": "B"})
    assert result.score == Decimal("0.25")


# ----- kết quả từng câu khi luyện -----
@pytest.mark.parametrize("given, status", [("B", "correct"), ("A", "wrong"), ("", "blank"), (None, "blank"), ({"a": True}, "blank")])
def test_question_result_multiple_choice(given, status):
    assert question_result(GOOD_KEY["q1"], given) == QuestionResult(status)


@pytest.mark.parametrize("given, status", [("3.5", "correct"), (" 3,50 ", "correct"), ("4", "wrong"), ("  ", "blank")])
def test_question_result_short_answer(given, status):
    assert question_result(GOOD_KEY["q3"], given) == QuestionResult(status)


@pytest.mark.parametrize("given, expected", [
    ({"a": True, "b": False, "c": True, "d": False}, QuestionResult("correct", 4, 4)),
    ({"a": True, "b": True, "c": False, "d": True}, QuestionResult("partial", 1, 4)),
    ({"a": True, "b": False}, QuestionResult("partial", 2, 4)),  # ý bỏ trống tính là chưa đúng
    ({"a": False, "b": True, "c": False, "d": True}, QuestionResult("wrong", 0, 4)),
    ({}, QuestionResult("blank", 0, 4)),
    (None, QuestionResult("blank", 0, 4)),
    ({"a": "true"}, QuestionResult("blank", 0, 4)),  # không phải bool thì không tính là đã chọn
])
def test_question_result_true_false_counts_correct_statements(given, expected):
    assert question_result(GOOD_KEY["q2"], given) == expected


def test_score_is_exact_decimal():
    key = {f"q{i}": {"type": "multiple_choice", "correct": "A"} for i in range(40)}
    answers = {f"q{i}": "A" for i in range(40)}
    assert grade(key, DEFAULT_SCORING, answers).score == Decimal("10.00")


@pytest.mark.parametrize(
    "given, correct, ok",
    [
        ("3,5", "3.5", True),
        (" 3.50 ", "3,5", True),
        ("-0", "0", True),
        ("2", "2.0", True),
        ("7/2", "3.5", False),  # không tự tính phân số: cô liệt kê cách viết chấp nhận
        ("", "3.5", False),
        (None, "3.5", False),
        ("Căn  Hai", "căn hai", True),
    ],
)
def test_short_answer_normalization(given, correct, ok):
    key = {"q": {"type": "short_answer", "correct": correct}}
    result = grade(key, DEFAULT_SCORING, {"q": given})
    assert (result.score > 0) is ok


def test_normalize_short_examples():
    assert normalize_short("3,50") == "3.5"
    assert normalize_short("0,0") == "0"
    assert normalize_short(".5") == normalize_short("0.5")
    assert normalize_short("−5") == normalize_short("-5")
    assert normalize_short("1 2") != normalize_short("12")
    assert normalize_short("  Abc   Def ") == "abc def"


def test_unsupported_question_type_raises():
    with pytest.raises(ValueError):
        grade({"q": {"type": "essay", "correct": "x"}}, DEFAULT_SCORING, {})


# ----- thang điểm cô tự đặt -----
SCALED_STRUCTURE = {"sections": [
    {"questions": [{"id": "1.1", "type": "multiple_choice"}, {"id": "1.2", "type": "multiple_choice"}]},
    {"questions": [{"id": "2.1", "type": "true_false", "statements": ["a", "b", "c", "d"]}]},
    {"questions": [{"id": "3.1", "type": "short_answer"}]},
]}
SCALED_KEY = {
    "1.1": {"type": "multiple_choice", "correct": "B"},
    "1.2": {"type": "multiple_choice", "correct": "C"},
    "2.1": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
    "3.1": {"type": "short_answer", "correct": "3,5"},
}
SCALE = {"total": "10", "sections": [
    {"points": "3", "weights": {"1.1": "1", "1.2": "2"}},
    {"points": "4", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
    {"points": "3", "weights": {"3.1": "1"}},
]}
ALL_RIGHT = {"1.1": "B", "1.2": "C", "2.1": {"a": True, "b": False, "c": True, "d": False}, "3.1": "3.5"}


def scale_with(section: int, **changes) -> dict:
    sections = [dict(s) for s in SCALE["sections"]]
    sections[section] = {**sections[section], **changes}
    return {**SCALE, "sections": sections}


def test_custom_scale_all_correct_gets_total():
    # SCALE có trọng số 1:2 như thang lưu trước khi mọi câu trong phần bằng nhau; vẫn chấm đúng như đã lưu.
    result = grade(SCALED_KEY, SCALE, ALL_RIGHT)
    assert result.score == result.max_score == Decimal("10")
    assert result.per_question == {"1.1": Decimal(1), "1.2": Decimal(2), "2.1": Decimal(4), "3.1": Decimal(3)}


def test_question_points_follow_weight_within_section():
    weights = {"1.1": "2", **{f"1.{i}": "1" for i in range(2, 15)}}  # tổng trọng số 15
    scale = {"total": "3", "sections": [{"points": "3", "weights": weights}]}
    result = grade({"1.1": SCALED_KEY["1.1"]}, scale, {"1.1": "B"})
    assert result.per_question["1.1"] == Decimal("0.4")


@pytest.mark.parametrize("mode, points", [("thpt", Decimal("2")), ("equal", Decimal("3"))])
def test_four_statement_question_three_right_by_mode(mode, points):
    scale = scale_with(1, true_false={"mode": mode})
    answers = {"2.1": {"a": True, "b": False, "c": True, "d": True}}
    assert grade(SCALED_KEY, scale, answers).per_question["2.1"] == points


@pytest.mark.parametrize("mode", ["thpt", "equal"])
def test_true_false_with_fewer_statements_is_split_equally_in_both_modes(mode):
    key = {"2.1": {"type": "true_false", "correct": {"a": True, "b": True, "c": False}}}
    scale = {"total": "3", "sections": [{"points": "3", "weights": {"2.1": "1"}, "true_false": {"mode": mode}}]}
    assert grade(key, scale, {"2.1": {"a": True, "b": True, "c": True}}).score == Decimal("2")


MIXED_TF_STRUCTURE = {"sections": [{"questions": [
    {"id": "2.1", "type": "true_false", "statements": ["a", "b", "c", "d"]},
    {"id": "2.2", "type": "true_false", "statements": ["a", "b", "c"]},
]}]}
MIXED_TF_KEY = {
    "2.1": {"type": "true_false", "correct": {"a": True, "b": False, "c": True, "d": False}},
    "2.2": {"type": "true_false", "correct": {"a": True, "b": True, "c": False}},
}


@pytest.mark.parametrize("mode", ["thpt", "equal"])
def test_questions_in_a_section_share_its_points_equally(mode):
    """Phần II 4 điểm gồm câu 4 ý và câu 3 ý: mỗi câu 2 điểm dù số ý khác nhau. Cô gửi trọng số và bậc thang riêng
    theo kiểu cũ thì khi lưu bị bỏ, phần vẫn chấm theo quy tắc chung."""
    sent = {"total": "4", "sections": [{"points": "4", "weights": {"2.1": "2", "2.2": "1"},
                                        "true_false": {"mode": mode, "ladders": {"3": ["0", "0.2", "0.5", "1"]}}}]}
    assert scale_problems(MIXED_TF_STRUCTURE, sent) == []
    scale = clean_scale(MIXED_TF_STRUCTURE, sent)
    answers = {"2.1": {"a": True, "b": False, "c": True, "d": True}, "2.2": {"a": True, "b": True, "c": False}}
    result = grade(MIXED_TF_KEY, scale, answers)

    question_points = Decimal(4) / 2
    four_right_three = Decimal(DEFAULT_SCORING["true_false"][3]) if mode == "thpt" else Decimal(3) / 4
    assert result.per_question == {"2.1": question_points * four_right_three, "2.2": question_points}
    assert result.per_question["2.1"] == (Decimal("1") if mode == "thpt" else Decimal("1.5"))
    assert result.score == (Decimal("3") if mode == "thpt" else Decimal("3.5"))
    # Câu 3 ý đúng 2/3 ý: chia đều theo ý ở cả hai chế độ, không theo bậc thang gửi kèm.
    partial = grade(MIXED_TF_KEY, scale, {"2.2": {"a": True, "b": True, "c": True}}).per_question["2.2"]
    assert partial == question_points * 2 / 3


def test_stored_ladder_from_before_the_rule_change_still_grades_as_stored():
    key = {"2.1": {"type": "true_false", "correct": {"a": True, "b": True, "c": False}}}
    scale = {"total": "4", "sections": [{"points": "4", "weights": {"2.1": "1"},
                                         "true_false": {"mode": "thpt", "ladders": {"3": ["0", "0.2", "0.5", "1"]}}}]}
    assert grade(key, scale, {}).score == 0
    assert grade(key, scale, {"2.1": {"a": True, "b": False, "c": True}}).score == Decimal("0.8")


def test_only_final_score_is_rounded_half_up():
    key = {f"1.{i}": {"type": "multiple_choice", "correct": "A"} for i in range(1, 9)}
    key["2.1"] = {"type": "multiple_choice", "correct": "A"}
    scale = {"total": "10", "sections": [
        {"points": "1", "weights": {f"1.{i}": "1" for i in range(1, 9)}},
        {"points": "9", "weights": {"2.1": "1"}},
    ]}
    result = grade(key, scale, {"1.1": "A", "2.1": "A"})
    assert result.per_question["1.1"] == Decimal("0.125")
    assert result.score == Decimal("9.13") and result.max_score == Decimal("10")


def test_half_up_is_exact_when_individual_question_points_repeat():
    key = {f"1.{index}": {"type": "multiple_choice", "correct": "A"} for index in range(1, 7)}
    scale = {"total": "0.11", "sections": [{"points": "0.11", "weights": dict.fromkeys(key, "1")}]}
    result = grade(key, scale, {f"1.{index}": "A" for index in range(1, 4)})
    assert result.score == Decimal("0.06") and result.max_score == Decimal("0.11")


def test_key_question_outside_every_section_raises():
    with pytest.raises(ValueError):
        grade({**SCALED_KEY, "4.1": SCALED_KEY["1.1"]}, SCALE, ALL_RIGHT)


def test_valid_scales_have_no_problems():
    assert scale_problems(SCALED_STRUCTURE, SCALE) == []
    assert scale_problems(SCALED_STRUCTURE, scale_with(1, true_false={"mode": "equal"})) == []


def with_points(total: str, *points: str) -> dict:
    """Đổi tổng và điểm từng phần cùng lúc để tổng các phần vẫn khớp, chỉ thử đúng một điều kiện."""
    return {"total": total, "sections": [{**s, "points": p} for s, p in zip(SCALE["sections"], points)]}


TOTAL_PROBLEM = "Tổng điểm phải lớn hơn 0, tối đa 1000 và có tối đa 2 chữ số thập phân."


@pytest.mark.parametrize(
    "scale, problem",
    [
        (with_points("0", "0", "0", "0"), TOTAL_PROBLEM),
        (with_points("1001", "994", "4", "3"), TOTAL_PROBLEM),
        ({**SCALE, "total": "10.005"}, TOTAL_PROBLEM),
        ({**SCALE, "sections": SCALE["sections"][:2]}, "Thang điểm có 2 phần nhưng đề có 3 phần."),
        (scale_with(0, weights={"1.1": "1"}), "Phần 1: trọng số phải có đủ và chỉ gồm các câu của phần."),
        (scale_with(0, weights={"1.1": "1", "1.2": "2", "9.9": "1"}),
         "Phần 1: trọng số phải có đủ và chỉ gồm các câu của phần."),
        (with_points("10", "-1", "4", "7"), "Phần 1: điểm phần phải từ 0 trở lên và có tối đa 2 chữ số thập phân."),
        (scale_with(0, points="2"), "Tổng điểm các phần là 9, phải bằng tổng điểm 10."),
        (scale_with(1, true_false=None), "Phần 2: chưa chọn cách chấm câu đúng/sai."),
    ],
)
def test_invalid_scales_report_exactly_the_broken_rule(scale, problem):
    assert scale_problems(SCALED_STRUCTURE, scale) == [problem]


def test_clean_scale_writes_plain_numbers_equal_weights_and_drops_unused_true_false_settings():
    """Trọng số và bậc thang gửi lên (kể cả không hợp lệ) bị bỏ: mọi câu trong phần bằng nhau, câu 4 ý theo mẫu THPT."""
    scale = {"total": "1E+1", "sections": [
        {"points": "3.00", "weights": {"1.1": "0", "1.2": "101"}, "true_false": {"mode": "equal"}},
        {"points": "4", "weights": {"2.1": "1.005"},
         "true_false": {"mode": "thpt", "ladders": {"4": ["0", "0.25", "0.5", "0.75", "1"], "3": ["0", "0.5", "1"]}}},
        {"points": "3", "weights": {"3.1": "1"}},
    ]}
    assert scale_problems(SCALED_STRUCTURE, scale) == []
    assert clean_scale(SCALED_STRUCTURE, scale) == {"total": "10", "sections": [
        {"points": "3", "weights": {"1.1": "1", "1.2": "1"}},
        {"points": "4", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
        {"points": "3", "weights": {"3.1": "1"}},
    ]}


def test_suggested_scale_gives_equal_weights_and_matches_legacy_for_same_maximum_sections():
    suggested = suggest_scale(SCALED_STRUCTURE)
    assert suggested == {"total": "2", "sections": [
        {"points": "0.5", "weights": {"1.1": "1", "1.2": "1"}},
        {"points": "1", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
        {"points": "0.5", "weights": {"3.1": "1"}},
    ]}
    assert scale_problems(SCALED_STRUCTURE, suggested) == []
    for answers in (ALL_RIGHT, {"1.1": "B", "2.1": {"a": True, "b": True}}, {}):
        legacy, scaled = grade(SCALED_KEY, DEFAULT_SCORING, answers), grade(SCALED_KEY, suggested, answers)
        assert (scaled.score, scaled.max_score) == (legacy.score, legacy.max_score)


def test_suggested_scale_splits_partial_true_false_with_fewer_statements_equally():
    """Câu 3 ý và câu 2 ý theo quy tắc mới chia đều theo ý, khác bậc thang cũ (0,25 / 0,5 và 0,1 / 0,25)."""
    structure = {"sections": [
        {"questions": [{"id": "1.1", "type": "true_false", "statements": ["a", "b", "c"]}]},
        {"questions": [{"id": "2.1", "type": "true_false", "statements": ["a", "b"]}]},
    ]}
    key = {
        "1.1": {"type": "true_false", "correct": {"a": True, "b": True, "c": False}},
        "2.1": {"type": "true_false", "correct": {"a": True, "b": False}},
    }
    answers = {"1.1": {"a": True, "b": True, "c": True}, "2.1": {"a": True, "b": True}}
    suggested = suggest_scale(structure)
    assert suggested == {"total": "0.75", "sections": [
        {"points": "0.5", "weights": {"1.1": "1"}, "true_false": {"mode": "thpt"}},
        {"points": "0.25", "weights": {"2.1": "1"}, "true_false": {"mode": "thpt"}},
    ]}
    assert scale_problems(structure, suggested) == []
    scaled, legacy = grade(key, suggested, answers), grade(key, DEFAULT_SCORING, answers)
    assert scaled.per_question == {"1.1": Decimal("0.5") * 2 / 3, "2.1": Decimal("0.125")}
    assert legacy.per_question == {"1.1": Decimal("0.25"), "2.1": Decimal("0.1")}
    assert (scaled.score, scaled.max_score) == (Decimal("0.46"), legacy.max_score)  # 0,4583… làm tròn ở tổng


def test_scale_built_like_the_review_screen_default_splits_three_statement_question_equally():
    """Màn duyệt luôn gửi thang: điểm phần gợi ý (1 + 0,5), trọng số "1", công tắc THPT bật."""
    sent = {"total": "1.5", "sections": [{"points": "1.5", "weights": {"2.1": "1", "2.2": "1"},
                                          "true_false": {"mode": "thpt"}}]}
    assert scale_problems(MIXED_TF_STRUCTURE, sent) == []
    scale = clean_scale(MIXED_TF_STRUCTURE, sent)
    result = grade(MIXED_TF_KEY, scale, {"2.2": {"a": True, "b": True, "c": True}})
    assert result.per_question == {"2.1": Decimal(0), "2.2": Decimal("0.75") * 2 / 3}
    assert result.score == Decimal("0.5")


# ----- tráo đề -----
def items(n: int = 8, **pins) -> list[ShuffleItem]:
    return [ShuffleItem(f"q{i}", ("A", "B", "C", "D"), **pins.get(f"q{i}", {})) for i in range(1, n + 1)]


def test_same_seed_gives_same_order():
    a = order_section(12345, "s1", items())
    b = order_section(12345, "s1", items())
    assert a == b


def test_different_seeds_give_different_orders():
    orders = {tuple(order_section(seed, "s1", items()).question_ids) for seed in range(50)}
    assert len(orders) > 40


def test_order_is_a_permutation_with_nothing_lost():
    order = order_section(7, "s1", items())
    assert sorted(order.question_ids) == sorted(i.id for i in items())
    for qid, opts in order.option_ids.items():
        assert sorted(opts) == ["A", "B", "C", "D"]


def test_pinned_question_keeps_its_position():
    its = [ShuffleItem("q1", ("A", "B")), ShuffleItem("q2", ("A", "B"), pin_position=True), ShuffleItem("q3", ("A", "B")), ShuffleItem("q4", ("A", "B"))]
    for seed in range(30):
        assert order_section(seed, "s1", its).question_ids[1] == "q2"


def test_pinned_options_keep_original_order():
    its = [ShuffleItem("q1", ("A", "B", "C", "D"), pin_options=True), ShuffleItem("q2", ("A", "B", "C", "D"))]
    for seed in range(30):
        assert order_section(seed, "s1", its).option_ids["q1"] == ["A", "B", "C", "D"]


def test_sections_are_shuffled_independently():
    one = order_section(5, "s1", items(4)).question_ids
    two = order_section(5, "s2", items(4)).question_ids
    assert sorted(one) == sorted(two)  # cùng tập câu, quyết định thứ tự riêng theo phần


def test_duplicate_ids_are_rejected():
    with pytest.raises(ValueError):
        order_section(1, "s1", [ShuffleItem("q1"), ShuffleItem("q1")])


def test_order_does_not_depend_on_input_order():
    its = items()
    a = order_section(99, "s1", its)
    b = order_section(99, "s1", list(reversed(its)))
    assert a.question_ids == b.question_ids
    assert a.option_ids == b.option_ids


def test_order_is_stable_across_runs_golden():
    """Kết quả cố định. Nếu test này đổi, mọi em đang thi sẽ thấy đề bị đổi thứ tự: không được đổi thuật toán."""
    order = order_section(2026, "s1", items(5))
    assert order.question_ids == ["q5", "q1", "q3", "q2", "q4"]
    assert order.option_ids["q1"] == ["C", "B", "D", "A"]
    assert order.option_ids["q2"] == ["B", "A", "C", "D"]


def test_shuffle_never_changes_which_option_is_correct():
    """Đáp án gắn với mã phương án gốc nên chấm không đổi dù hiển thị bị tráo."""
    key = {"q1": {"type": "multiple_choice", "correct": "C"}}
    order = order_section(31, "s1", [ShuffleItem("q1", ("A", "B", "C", "D"))])
    labels = display_labels(order.option_ids["q1"])
    shown_correct = labels["C"]  # em thấy đáp án đúng ở chữ này
    assert shown_correct in "ABCD"
    # em chọn đúng phương án (mã gốc C) bất kể nó hiện ở chữ nào
    assert grade(key, DEFAULT_SCORING, {"q1": "C"}).score == Decimal("0.25")
    assert grade(key, DEFAULT_SCORING, {"q1": "A"}).score == 0


def test_display_labels_follow_shuffled_order():
    assert display_labels(["C", "A", "D", "B"]) == {"C": "A", "A": "B", "D": "C", "B": "D"}


@pytest.mark.parametrize(
    "texts, ok",
    [
        (["1", "2", "3", "4"], True),
        (["x = 1", "x = 2", "Cả A và B đều đúng", "Không có đáp án nào"], False),
        (["Tất cả các phương án trên"], False),
        (["Cả ba đều sai"], False),
        (["Chỉ B và C"], False),
        (["vectơ AB", "vectơ AC"], True),
    ],
)
def test_options_referring_to_each_other_are_not_shufflable(texts, ok):
    assert options_are_shufflable(texts) is ok


# ----- hình dạng bài làm -----
@pytest.mark.parametrize(
    "answers",
    [
        {"q2": {"a": "true"}},
        {"q2": {"a": 1}},
        {"q1": 5},
        {"q1": None},
        {"": "A"},
        {"q1": "x" * 201},
        {f"q{i}": "A" for i in range(301)},
        {"q2": {chr(97 + i): True for i in range(9)}},
        ["A"],
    ],
)
def test_malformed_answers_are_rejected(answers):
    from app.modules.exams.domain.answers import validate_answers
    from app.modules.exams.domain.exceptions import InvalidAnswers

    with pytest.raises(InvalidAnswers):
        validate_answers(answers)


def test_well_formed_answers_pass_unchanged():
    from app.modules.exams.domain.answers import validate_answers

    answers = {"q1": "B", "q2": {"a": True, "b": False}, "q3": "3,5", "q4": ""}
    assert validate_answers(answers) is answers


def _docx_paper_row(shuffle_questions: bool | None):
    from types import SimpleNamespace

    def block(text: str) -> dict:
        return {"kind": "text", "text": text, "ref": "", "latex": "", "needs_conversion": False}

    questions = [
        {
            "id": f"1.{number}", "number": number, "type": "multiple_choice", "options": list("ABCD"),
            "content": {"stem": [block(f"Câu {number}")], "options": {label: [block(f"Phương án {label}{number}")] for label in "ABCD"}},
        }
        for number in range(1, 6)
    ]
    return SimpleNamespace(
        kind="structured", source_kind="docx", shuffle_questions=shuffle_questions, title="Đề Word",
        structure={"sections": [{"title": "Trắc nghiệm", "questions": questions}]}, source_file_id=1,
    )


@pytest.mark.parametrize("shuffle_questions", [True, None])  # None: cô chưa chọn, giữ mặc định là đảo
def test_docx_paper_is_shuffled_when_exam_shuffles(shuffle_questions):
    from app.modules.exams.domain.paper_view import build_exam_paper
    from app.modules.exams.domain.shuffle import DOCX_SHUFFLE_VERSION

    orders = {
        tuple(q["id"] for q in build_exam_paper(_docx_paper_row(shuffle_questions), seed, DOCX_SHUFFLE_VERSION)["sections"][0]["questions"])
        for seed in range(10)
    }
    assert len(orders) > 1


def test_docx_paper_keeps_file_order_when_exam_does_not_shuffle():
    """Kỳ thi tắt đảo câu: mọi lượt, kể cả lượt đã có seed, thấy đúng thứ tự câu và phương án trong tệp."""
    from app.modules.exams.domain.paper_view import build_exam_paper
    from app.modules.exams.domain.shuffle import DOCX_SHUFFLE_VERSION

    for seed in range(10):
        questions = build_exam_paper(_docx_paper_row(False), seed, DOCX_SHUFFLE_VERSION)["sections"][0]["questions"]
        assert [q["id"] for q in questions] == ["1.1", "1.2", "1.3", "1.4", "1.5"]
        assert all(q["options"] == list("ABCD") and "option_labels" not in q for q in questions)


@pytest.mark.parametrize("solution, expected", [
    ({}, False),
    ({"solution_text": "Ta có f'(x) = 2x nên ..."}, True),  # lời giải tự luận, không có "Chọn ..."
    ({"solution_choice": "B"}, True),
    ({"solution_statements": {"a": True}}, True),
])
def test_docx_review_question_reports_solution_without_sending_it(solution, expected):
    from app.modules.exams.teacher.imports.schemas import DocxReviewQuestion

    question = DocxReviewQuestion.model_validate({
        "number": 1, "kind": "short_answer", "stem": [], "options": {}, "flags": [],
        "answer": {"status": "missing", "value": None}, **solution,
    })
    assert question.has_solution is expected
    assert "solution_text" not in question.model_dump()


@pytest.mark.parametrize("page_view, shuffle_questions, source_kind, shown", [
    (True, False, "docx", True),
    (False, False, "docx", False),
    (True, None, "docx", False),   # cô chưa chọn đảo: khi thi coi như đảo, không xem trang
    (True, True, "docx", False),
    (True, False, "pdf", False),   # đề PDF đã luôn xem trang theo kind="pdf"
])
def test_page_view_flag_only_for_unshuffled_word_exam(page_view, shuffle_questions, source_kind, shown):
    from app.modules.exams.domain.paper_view import build_exam_paper
    from app.modules.exams.domain.shuffle import DOCX_SHUFFLE_VERSION

    row = _docx_paper_row(shuffle_questions)
    row.page_view, row.source_kind = page_view, source_kind
    paper = build_exam_paper(row, 7, DOCX_SHUFFLE_VERSION)
    assert paper.get("page_view", False) is shown


def _room_service_with(tmp_path, *, page_view, shuffle_questions, kind="docx", sha="3" * 64):
    from types import SimpleNamespace

    from app.modules.exams.student.room.service import StudentRoomService

    service = StudentRoomService(repository=None, attempts=None, storage_root=tmp_path)  # type: ignore[arg-type]
    paper = SimpleNamespace(page_view=page_view, shuffle_questions=shuffle_questions, source_file_id=5)
    source = SimpleNamespace(kind=kind, sha256=sha, owner_id=1, storage_path="de.docx")
    service._attempt_paper_and_source = lambda claims: (paper, source)  # type: ignore[method-assign]
    return service


def test_paper_file_serves_the_pdf_prepared_at_publish_for_page_view(tmp_path):
    from app.modules.exams.source_files.docx_preview import PREVIEW_NAME
    from app.modules.exams.source_files.libreoffice import derived_root

    service = _room_service_with(tmp_path, page_view=True, shuffle_questions=False)
    cached = derived_root(tmp_path) / ("3" * 64) / PREVIEW_NAME
    cached.parent.mkdir(parents=True)
    cached.write_bytes(b"%PDF-1.7")
    assert service.paper_file(claims=None) == cached


@pytest.mark.parametrize("page_view, shuffle_questions, prepared", [
    (True, False, False),  # PDF đã mất (ví dụ mất thư mục _derived): không chuyển lại giữa giờ thi
    (False, False, True),  # kỳ thi không bật xem trang
    (True, None, True),
    (True, True, True),
])
def test_paper_file_refuses_word_exam_without_page_view_or_pdf(tmp_path, page_view, shuffle_questions, prepared):
    from app.modules.exams.domain.exceptions import ExamNotFound
    from app.modules.exams.source_files.docx_preview import PREVIEW_NAME
    from app.modules.exams.source_files.libreoffice import derived_root

    service = _room_service_with(tmp_path, page_view=page_view, shuffle_questions=shuffle_questions)
    if prepared:
        cached = derived_root(tmp_path) / ("3" * 64) / PREVIEW_NAME
        cached.parent.mkdir(parents=True)
        cached.write_bytes(b"%PDF-1.7")
    with pytest.raises(ExamNotFound):
        service.paper_file(claims=None)


def _edit_block(kind: str, text: str = "", latex: str = "", ref: str = "") -> dict:
    return {"kind": kind, "text": text, "ref": ref, "latex": latex, "needs_conversion": False}


def test_asset_tokens_count_each_kind_including_formulas_with_latex():
    from app.modules.exams.domain.question_edits import asset_tokens

    blocks = [
        _edit_block("text", "Cho "), _edit_block("formula", latex="x^2", ref="word/media/a.wmf"),
        _edit_block("formula", ref="word/media/b.wmf"), _edit_block("image", ref="word/media/c.png"),
        _edit_block("table"),
    ]
    assert asset_tokens(blocks) == [None, "[[công thức 1]]", "[[công thức 2]]", "[[hình 1]]", "[[bảng 1]]"]


def test_pin_edit_assets_keeps_image_formulas_of_old_edits_before_latex_backfill():
    from app.modules.exams.domain.question_edits import pin_edit_assets

    stem = [
        _edit_block("text", "Cho "), _edit_block("formula", latex="x^2", ref="word/media/a.wmf"),
        _edit_block("text", " và "), _edit_block("formula", ref="word/media/b.wmf"),
        _edit_block("image", ref="word/media/c.png"), _edit_block("table"),
    ]
    option_a = [_edit_block("formula", ref="word/media/d.wmf")]
    content = {
        "stem": stem, "options": {"A": option_a, "B": [_edit_block("text", "2")]},
        # Bản sửa cũ: công thức chỉ có ảnh không nằm trong chữ; hình 1 cô đã đặt mốc (dạng NFD vẫn nhận).
        "edits": {"stem": "Biết $x^3$ và " + "[[hình 1]]".replace("ì", "i\u0300"), "A": "$[[công thức 1]]$", "B": "3",
                  "C": "lạ"},
    }
    pinned = pin_edit_assets(content)
    assert pinned["edits"] == {
        "stem": content["edits"]["stem"] + "[[công thức 2]][[bảng 1]]",
        # Mốc nằm trong $...$ là chữ của công thức (giống giao diện), nên vẫn thiếu mốc thật.
        "A": "$[[công thức 1]]$[[công thức 1]]", "B": "3", "C": "lạ",
    }
    assert content["edits"]["A"] == "$[[công thức 1]]$"  # không sửa bản gốc
    assert pin_edit_assets(pinned) == pinned
    assert pin_edit_assets({"stem": stem, "options": {}}) == {"stem": stem, "options": {}}


def test_edit_plain_text_drops_tokens_only():
    from app.modules.exams.domain.question_edits import edit_plain_text

    assert edit_plain_text("Cho [[hình 1]] và $x$ [[ảnh 2]]").split() == ["Cho", "và", "$x$", "[[ảnh", "2]]"]
    assert edit_plain_text(" [[hình 1]] ") == ""
