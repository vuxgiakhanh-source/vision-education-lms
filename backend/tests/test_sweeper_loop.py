import sys

import pytest

from scripts import sweep_attempts
from contextlib import nullcontext


def test_sweeper_accepts_subsecond_interval(monkeypatch):
    monkeypatch.setattr(sys, "argv", ["sweep_attempts", "--loop", "0.25"])
    for name in ("sweep_once", "finalize_attendance_once", "release_expired_classes_once"):
        monkeypatch.setattr(sweep_attempts, name, lambda: 0)

    def end_loop(interval):
        assert interval == 0.25
        raise KeyboardInterrupt

    monkeypatch.setattr(sweep_attempts.time, "sleep", end_loop)
    with pytest.raises(KeyboardInterrupt):
        sweep_attempts.main()


def test_sweep_publishes_when_a_later_batch_fails(monkeypatch):
    class PartiallyCommittedSweep:
        def __init__(self, repository):
            pass

        def sweep(self, *, after_commit):
            after_commit(100)
            raise RuntimeError("later batch failed")

    published = []
    monkeypatch.setattr(sweep_attempts, "get_session_factory", lambda: lambda: nullcontext(object()))
    monkeypatch.setattr(sweep_attempts, "AttemptService", PartiallyCommittedSweep)
    monkeypatch.setattr(sweep_attempts, "publish", published.append)
    with pytest.raises(RuntimeError, match="later batch failed"):
        sweep_attempts.sweep_once()
    assert published == [("exams", "monitor", "reports")]


@pytest.mark.parametrize("value", ["nan", "inf", "-1"])
def test_sweeper_rejects_invalid_intervals(monkeypatch, value):
    monkeypatch.setattr(sys, "argv", ["sweep_attempts", "--loop", value])
    with pytest.raises(SystemExit) as error:
        sweep_attempts.main()
    assert error.value.code == 2
