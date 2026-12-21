import signal
import sys
from threading import Event

import pytest

from scripts import sweep_attempts
from contextlib import nullcontext


def test_sweeper_accepts_subsecond_interval(monkeypatch):
    monkeypatch.setattr(sweep_attempts, "send_due_notices_once", lambda: None)
    monkeypatch.setattr(sys, "argv", ["sweep_attempts", "--loop", "0.25"])
    for name in ("sweep_once", "sweep_practice_once", "publish_due_results_once", "finalize_attendance_once",
                 "release_expired_classes_once"):
        monkeypatch.setattr(sweep_attempts, name, lambda: 0)

    def end_loop(interval):
        assert interval == 0.25
        raise KeyboardInterrupt

    monkeypatch.setattr(sweep_attempts.time, "sleep", end_loop)
    with pytest.raises(KeyboardInterrupt):
        sweep_attempts.main()


@pytest.mark.parametrize("during_scan", [False, True])
def test_stop_finishes_current_scan_and_does_not_start_another(monkeypatch, during_scan):
    previous = signal.getsignal(signal.SIGTERM)
    monkeypatch.setattr(sweep_attempts, "send_due_notices_once", lambda: None)
    monkeypatch.setattr(sys, "argv", ["sweep_attempts", "--loop", "60"])
    calls = []

    def stop():
        handler = signal.getsignal(signal.SIGTERM)
        assert callable(handler)
        handler(signal.SIGTERM, None)

    def scan():
        calls.append("scan")
        if during_scan:
            stop()
        return 0

    def sleep(seconds):
        assert seconds <= 0.25
        assert not during_scan and calls == ["scan", "last"]
        stop()

    monkeypatch.setattr(sweep_attempts.time, "sleep", sleep)
    monkeypatch.setattr(sweep_attempts, "sweep_once", scan)
    for name in ("sweep_practice_once", "publish_due_results_once", "finalize_attendance_once"):
        monkeypatch.setattr(sweep_attempts, name, lambda: 0)
    monkeypatch.setattr(sweep_attempts, "release_expired_classes_once", lambda: calls.append("last") or 0)
    assert sweep_attempts.main() == 0
    assert calls == ["scan", "last"]
    assert signal.getsignal(signal.SIGTERM) == previous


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


def test_practice_sweep_can_finish_while_the_official_sweep_is_running(monkeypatch):
    official_started = Event()
    practice_finished = Event()

    def sweep_official():
        official_started.set()
        assert practice_finished.wait(2)
        return 0

    def sweep_practice():
        assert official_started.wait(2)
        practice_finished.set()
        return 0

    monkeypatch.setattr(sweep_attempts, "send_due_notices_once", lambda: None)
    monkeypatch.setattr(sys, "argv", ["sweep_attempts"])
    monkeypatch.setattr(sweep_attempts, "sweep_once", sweep_official)
    monkeypatch.setattr(sweep_attempts, "sweep_practice_once", sweep_practice)
    for name in ("publish_due_results_once", "finalize_attendance_once", "release_expired_classes_once"):
        monkeypatch.setattr(sweep_attempts, name, lambda: 0)
    assert sweep_attempts.main() == 0


@pytest.mark.parametrize("value", ["nan", "inf", "-1"])
def test_sweeper_rejects_invalid_intervals(monkeypatch, value):
    monkeypatch.setattr(sweep_attempts, "send_due_notices_once", lambda: None)
    monkeypatch.setattr(sys, "argv", ["sweep_attempts", "--loop", value])
    with pytest.raises(SystemExit) as error:
        sweep_attempts.main()
    assert error.value.code == 2


def test_notice_change_during_refresh_is_not_lost(monkeypatch):
    versions = {"reports": "1"}
    calls = []

    def scan():
        calls.append(versions["reports"])
        versions["reports"] = "2"

    monkeypatch.setattr(sweep_attempts, "notice_source_versions", lambda: versions.copy())
    monkeypatch.setattr(sweep_attempts, "send_due_notices_once", scan)
    baseline = sweep_attempts.refresh_changed_notices({"reports": "0"})
    baseline = sweep_attempts.refresh_changed_notices(baseline)
    sweep_attempts.refresh_changed_notices(baseline)
    assert calls == ["1", "2"]
