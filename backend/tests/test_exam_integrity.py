"""Ngưỡng đánh dấu em cần cô xem lại (domain/integrity.py). Chỉ là gợi ý, không tự trừ điểm."""

from __future__ import annotations

import pytest

from app.modules.exams.domain.integrity import (
    FLAG_AWAY_COUNT,
    FLAG_AWAY_MS,
    FLAG_FULLSCREEN_EXIT_COUNT,
    FLAGGED,
    OK,
    WARN_OFFLINE_COUNT,
    WARNING,
    assess,
)


def run(away_count=0, away_ms=0, fullscreen_exit_count=0, offline_count=0):
    return assess(
        away_count=away_count, away_ms=away_ms, fullscreen_exit_count=fullscreen_exit_count, offline_count=offline_count
    )


def test_clean_attempt_is_ok_without_reasons():
    result = run()
    assert result.status == OK and result.reasons == []


@pytest.mark.parametrize(
    "counters",
    [
        {"away_count": FLAG_AWAY_COUNT},
        {"away_count": 1, "away_ms": FLAG_AWAY_MS},
        {"fullscreen_exit_count": FLAG_FULLSCREEN_EXIT_COUNT},
    ],
)
def test_reaching_any_threshold_flags(counters):
    assert run(**counters).status == FLAGGED


@pytest.mark.parametrize(
    "counters",
    [
        {"away_count": FLAG_AWAY_COUNT - 1, "away_ms": FLAG_AWAY_MS - 1},
        {"fullscreen_exit_count": FLAG_FULLSCREEN_EXIT_COUNT - 1},
        {"offline_count": WARN_OFFLINE_COUNT},
    ],
)
def test_just_below_threshold_only_warns(counters):
    assert run(**counters).status == WARNING


def test_offline_never_flags_and_few_offline_is_ok():
    assert run(offline_count=WARN_OFFLINE_COUNT - 1).status == OK
    assert run(offline_count=500).status == WARNING


def test_reasons_are_vietnamese_and_list_every_crossed_threshold():
    result = run(away_count=4, away_ms=45_000, fullscreen_exit_count=1)
    assert result.status == FLAGGED
    assert result.reasons == [
        "Rời màn hình thi 4 lần (ngưỡng 3).",
        "Rời màn hình thi tổng 45 giây (ngưỡng 30 giây).",
        "Thoát toàn màn hình 1 lần.",
    ]


def test_below_threshold_reason_summarises_away_time():
    assert run(away_count=2, away_ms=7_000).reasons == ["Rời màn hình thi 2 lần, tổng 7 giây."]


def test_negative_or_missing_counters_are_treated_as_zero():
    assert assess(away_count=-5, away_ms=None, fullscreen_exit_count=0, offline_count=-1).status == OK
