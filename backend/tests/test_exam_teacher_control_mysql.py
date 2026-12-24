"""Test phần giáo viên theo dõi và điều khiển phòng thi, cùng ghi sự kiện, trên MySQL thật.

Dùng lại fixture `engine`, `world` của exam_attempts (kỳ thi 08:00–10:00, 90 phút, 40 học sinh).
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.enums.user_role import UserRole
from app.models.exam import Exam
from app.models.exam_attempt import ExamAttempt, ExamAttemptEvent, ExamGradeHistory
from app.models.user import User
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService, Progress
from app.modules.exams.domain.exceptions import (
    AttemptClosed,
    EpochMismatch,
    ExamExtensionBusy,
    ExamNotFound,
    InvalidTeacherAction,
    NotAllowedToEnter,
)
from app.modules.exams.teacher.control.service import TeacherControlService
from app.modules.exams.teacher.monitor.repository import MonitorRepository
from app.modules.exams.teacher.monitor.service import MonitorService
from exam_attempts import (
    CLOSES,
    FULL_MARKS,
    OPENS,
    Clock,
    count,
    errs,
    fetch,
    oks,
    run_parallel,
    service_for,
    start_attempt,
)
from exam_attempts import engine as engine_fixture  # noqa: F401
from exam_attempts import pytestmark as pytestmark
from exam_attempts import world as world_fixture  # noqa: F401 - pytest fixture

TEACHER_REASON = "Mất điện giữa giờ"


def teacher_service(db: Session, clock: Clock) -> TeacherControlService:
    return TeacherControlService(AttemptService(AttemptRepository(db), now_fn=clock))


def test_reschedule_published_exam(engine, world):
    clock = Clock(OPENS - timedelta(hours=1))
    fields = dict(version=1, previous_close=CLOSES, opens_at=OPENS + timedelta(days=1),
                  closes_at=CLOSES + timedelta(days=1), duration_minutes=60)
    with Session(engine) as db:
        control = teacher_service(db, clock)
        with pytest.raises(ExamNotFound):
            control.reschedule(world["exam"], teacher_id=-1, **fields)
        with pytest.raises(InvalidTeacherAction):
            control.reschedule(world["exam"], teacher_id=world["teacher"], **dict(fields, duration_minutes=121))
        control.reschedule(world["exam"], teacher_id=world["teacher"], **fields)
        with pytest.raises(InvalidTeacherAction):
            control.reschedule(world["exam"], teacher_id=world["teacher"], **fields)
    with pytest.raises(NotAllowedToEnter):
        start_attempt(engine, world, Clock(OPENS))
    view = start_attempt(engine, world, Clock(fields["opens_at"]))
    assert view.deadline_at == fields["opens_at"] + timedelta(minutes=60)
    with Session(engine) as db, pytest.raises(InvalidTeacherAction):
        teacher_service(db, clock).reschedule(world["exam"], teacher_id=world["teacher"],
            **dict(fields, version=2, previous_close=fields["closes_at"], duration_minutes=50))


def test_reschedule_races_first_start(engine, world):
    def race(service, i):
        if i:
            return service.start(world["exam"], world["students"][0])
        return TeacherControlService(service).reschedule(world["exam"], teacher_id=world["teacher"],
            version=1, previous_close=CLOSES, opens_at=OPENS + timedelta(days=1),
            closes_at=CLOSES + timedelta(days=1), duration_minutes=60)
    results = run_parallel(engine, Clock(OPENS), 2, race)
    assert len(oks(results)) == 1
    assert isinstance(errs(results)[0], (InvalidTeacherAction, NotAllowedToEnter))
    with Session(engine) as db:
        exam = db.get(Exam, world["exam"])
        attempt = db.scalar(select(ExamAttempt).where(ExamAttempt.exam_id == exam.id))
        assert (attempt is None) == (exam.opens_at > OPENS)


def events_of(engine, attempt_id: int) -> list[ExamAttemptEvent]:
    with Session(engine) as db:
        return list(db.scalars(select(ExamAttemptEvent).where(ExamAttemptEvent.attempt_id == attempt_id).order_by(ExamAttemptEvent.id)))


# ----- theo dõi -----
def test_overview_classifies_every_participant(engine, world):
    early = Clock(OPENS + timedelta(minutes=1))
    now = Clock(OPENS + timedelta(minutes=3))
    sids = world["students"]
    # 1: đang làm (vừa báo tín hiệu), 2: mất kết nối (báo lần cuối cách 2 phút), 3: đã nộp, 4: bị tự chốt
    v = {i: start_attempt(engine, world, early, index=i) for i in (1, 2, 3, 4)}
    with Session(engine) as db:
        service_for(db, now).sync(v[1].id, sids[1], epoch=1, base_version=0, answers={"q1": "A", "q2": {"a": True}, "q3": ""},
                                  progress=Progress(current_item="q2", away_count=2, away_ms=7000, fullscreen_exit_count=1, offline_count=3))
        service_for(db, early).sync(v[2].id, sids[2], epoch=1, base_version=0, answers={"q1": "B"},
                                    progress=Progress(fullscreen_exit_count=3))
        service_for(db, now).submit(v[3].id, sids[3], epoch=1, answers=FULL_MARKS, request_id="r3")
        teacher_service(db, now).force_submit(v[4].id, teacher_id=world["teacher"], reason="Kết thúc sớm")

    with Session(engine) as db:
        overview = MonitorService(MonitorRepository(db), now_fn=now).overview(world["exam"], world["teacher"])
    by_id = {s.student_id: s for s in overview.students}
    assert by_id[sids[0]].state == "not_started" and by_id[sids[0]].attempt_id is None
    assert by_id[sids[1]].state == "in_progress"
    assert by_id[sids[2]].state == "disconnected"
    assert by_id[sids[3]].state == "submitted"
    assert by_id[sids[4]].state == "auto_submitted"
    assert overview.totals["total"] == 40
    assert overview.totals["not_started"] == 36
    one = by_id[sids[1]]
    assert (one.current_item, one.away_count, one.away_ms, one.fullscreen_exit_count, one.offline_count) == ("q2", 2, 7000, 1, 3)
    assert one.answered == 2  # ô "q3" xóa trắng không tính là đã làm
    # Dưới ngưỡng đỏ: chỉ nhắc cô để ý, không đánh dấu và không ảnh hưởng điểm.
    assert one.integrity == "warning" and one.integrity_reasons
    assert by_id[sids[0]].integrity == "ok" and by_id[sids[0]].integrity_reasons == []
    assert by_id[sids[2]].integrity == "flagged"  # chạm ngưỡng thoát toàn màn hình
    assert overview.totals["flagged"] == 1
    assert by_id[sids[3]].score == Decimal("1.75")


def test_overview_shows_only_the_current_attempt_of_each_student(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    sid = world["students"][5]
    first = start_attempt(engine, world, clock, index=5)
    with Session(engine) as db:
        service_for(db, clock).submit(first.id, sid, epoch=1, answers=FULL_MARKS, request_id="r1")
        new_id = teacher_service(db, clock).open_extra_attempt(world["exam"], sid, teacher_id=world["teacher"], reason=TEACHER_REASON)
        overview = MonitorService(MonitorRepository(db), now_fn=clock).overview(world["exam"], world["teacher"])
    row = next(s for s in overview.students if s.student_id == sid)
    assert (row.attempt_id, row.attempt_no, row.extra_attempt_reason) == (new_id, 2, TEACHER_REASON)
    assert overview.totals["total"] == 40  # không nhân đôi dòng của em có hai lượt


# ----- gia hạn -----
def test_extend_one_attempt_moves_deadline_and_writes_audit_log(engine, world):
    clock = Clock(OPENS + timedelta(minutes=10))
    view = start_attempt(engine, world, clock, index=6)
    with Session(engine) as db:
        new_deadline = teacher_service(db, clock).extend_attempt(view.id, minutes=15, teacher_id=world["teacher"], reason=TEACHER_REASON)
    assert new_deadline == view.deadline_at + timedelta(minutes=15)
    assert fetch(engine, view.id).deadline_at == new_deadline
    log = [e for e in events_of(engine, view.id) if e.type == "teacher_extend"]
    assert len(log) == 1
    assert log[0].payload["teacher_id"] == world["teacher"] and log[0].payload["reason"] == TEACHER_REASON


def test_extension_lets_the_student_keep_saving_past_the_old_deadline(engine, world):
    view = start_attempt(engine, world, Clock(OPENS), index=7)  # hạn 09:30
    sid = world["students"][7]
    with Session(engine) as db:
        teacher_service(db, Clock(OPENS)).extend_attempt(view.id, minutes=20, teacher_id=world["teacher"], reason=TEACHER_REASON)
        past_old_deadline = Clock(view.deadline_at + timedelta(minutes=10))
        assert service_for(db, past_old_deadline).sync(view.id, sid, epoch=1, base_version=0, answers={"q1": "A"}) == 1


@pytest.mark.parametrize("minutes", [0, -5, 241, 1.5, True, None])
def test_extension_minutes_are_bounded(engine, world, minutes):
    view = start_attempt(engine, world, Clock(OPENS), index=8)
    with Session(engine) as db:
        with pytest.raises(InvalidTeacherAction):
            teacher_service(db, Clock(OPENS)).extend_attempt(view.id, minutes=minutes, teacher_id=world["teacher"], reason=TEACHER_REASON)
    assert fetch(engine, view.id).deadline_at == view.deadline_at


@pytest.mark.parametrize("reason", ["", "   ", None])
def test_every_teacher_action_requires_a_reason(engine, world, reason):
    view = start_attempt(engine, world, Clock(OPENS), index=9)
    with Session(engine) as db:
        svc = teacher_service(db, Clock(OPENS))
        with pytest.raises(InvalidTeacherAction):
            svc.extend_attempt(view.id, minutes=5, teacher_id=world["teacher"], reason=reason)
        with pytest.raises(InvalidTeacherAction):
            svc.force_submit(view.id, teacher_id=world["teacher"], reason=reason)
        with pytest.raises(InvalidTeacherAction):
            svc.extend_exam(world["exam"], minutes=5, teacher_id=world["teacher"], reason=reason)
    assert fetch(engine, view.id).status == "in_progress"
    assert events_of(engine, view.id) == []


def test_cannot_extend_a_submitted_attempt(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    view = start_attempt(engine, world, clock, index=10)
    with Session(engine) as db:
        service_for(db, clock).submit(view.id, world["students"][10], epoch=1, answers=FULL_MARKS, request_id="r1")
        with pytest.raises(InvalidTeacherAction):
            teacher_service(db, clock).extend_attempt(view.id, minutes=5, teacher_id=world["teacher"], reason=TEACHER_REASON)


@pytest.mark.parametrize("now", [OPENS - timedelta(seconds=1), CLOSES, CLOSES + timedelta(minutes=2)])
def test_room_extension_requires_open_window(engine, world, now):
    with Session(engine) as db:
        with pytest.raises(InvalidTeacherAction):
            teacher_service(db, Clock(now)).extend_exam(
                world["exam"], minutes=5, teacher_id=world["teacher"], reason=TEACHER_REASON,
            )
        assert not db.in_transaction()
        assert db.get(Exam, world["exam"]).closes_at == CLOSES


def test_individual_extension_rechecks_cancellation_after_ownership_check(engine, world):
    clock = Clock(OPENS + timedelta(minutes=10))
    view = start_attempt(engine, world, clock)

    class CancelBeforeLock(AttemptRepository):
        def lock_attempt(self, attempt_id, student_id=None):
            with Session(engine) as other:
                teacher_service(other, clock).cancel_exam(
                    world["exam"], teacher_id=world["teacher"], reason="Hủy kỳ thi",
                )
            return super().lock_attempt(attempt_id, student_id)

    with Session(engine) as db:
        control = TeacherControlService(AttemptService(CancelBeforeLock(db), now_fn=clock))
        with pytest.raises(InvalidTeacherAction):
            control.extend_attempt(view.id, minutes=5, teacher_id=world["teacher"], reason=TEACHER_REASON)
    assert fetch(engine, view.id).deadline_at == view.deadline_at
    assert not events_of(engine, view.id)


def test_individual_extension_uses_personal_deadline_after_close(engine, world):
    view = start_attempt(engine, world, Clock(CLOSES - timedelta(minutes=10)))
    with Session(engine) as db:
        def extend(now):
            return teacher_service(db, Clock(now)).extend_attempt(
                view.id, minutes=5, teacher_id=world["teacher"], reason=TEACHER_REASON,
            )

        assert extend(CLOSES - timedelta(seconds=1)) == CLOSES + timedelta(minutes=5)
        assert extend(CLOSES) == CLOSES + timedelta(minutes=10)
        with pytest.raises(InvalidTeacherAction):
            extend(CLOSES + timedelta(minutes=10))
        assert fetch(engine, view.id).deadline_at == CLOSES + timedelta(minutes=10)
        assert len([e for e in events_of(engine, view.id) if e.type == "teacher_extend"]) == 2


def test_room_extension_skips_expired_attempt_awaiting_sweep(engine, world):
    expired = start_attempt(engine, world, Clock(OPENS), index=0)
    active = start_attempt(engine, world, Clock(OPENS + timedelta(minutes=15)), index=1)
    with Session(engine) as db:
        count = teacher_service(db, Clock(expired.deadline_at)).extend_exam(
            world["exam"], minutes=5, teacher_id=world["teacher"], reason=TEACHER_REASON,
        )
    assert count == 1
    assert fetch(engine, expired.id).deadline_at == expired.deadline_at
    assert not events_of(engine, expired.id)
    assert fetch(engine, active.id).deadline_at == active.deadline_at + timedelta(minutes=5)


def _hold_attempt_lock(engine, attempt_id, seconds):
    """Keep one attempt row locked from another connection, like an autosave or a submit batch."""
    import threading

    locked, done = threading.Event(), threading.Event()

    def hold():
        with Session(engine) as other, other.begin():
            other.execute(select(ExamAttempt.id).where(ExamAttempt.id == attempt_id).with_for_update())
            locked.set()
            done.wait(seconds)

    thread = threading.Thread(target=hold)
    thread.start()
    assert locked.wait(5)
    return thread, done


def test_room_extension_waits_out_a_short_attempt_lock(engine, world):
    clock = Clock(OPENS + timedelta(minutes=10))
    busy, free = (start_attempt(engine, world, clock, index=i) for i in (16, 17))
    thread, _ = _hold_attempt_lock(engine, busy.id, 0.3)
    try:
        with Session(engine) as db:
            touched = teacher_service(db, clock).extend_exam(
                world["exam"], minutes=10, teacher_id=world["teacher"], reason=TEACHER_REASON,
            )
    finally:
        thread.join()
    assert touched == 2
    for view in (busy, free):
        assert fetch(engine, view.id).deadline_at == view.deadline_at + timedelta(minutes=10)


def test_room_extension_gives_up_cleanly_while_an_attempt_stays_locked(engine, world, monkeypatch):
    clock = Clock(OPENS + timedelta(minutes=10))
    busy, free = (start_attempt(engine, world, clock, index=i) for i in (18, 19))
    original = MonitorRepository.lock_extendable_attempt_ids
    monkeypatch.setattr(MonitorRepository, "lock_extendable_attempt_ids",
                        lambda self, exam_id, now: original(self, exam_id, now, wait_seconds=0.05))
    thread, release = _hold_attempt_lock(engine, busy.id, 10)
    try:
        with Session(engine) as db:
            with pytest.raises(ExamExtensionBusy):
                teacher_service(db, clock).extend_exam(
                    world["exam"], minutes=10, teacher_id=world["teacher"], reason=TEACHER_REASON,
                )
            assert not db.in_transaction()
    finally:
        release.set()
        thread.join()
    with Session(engine) as db:
        assert db.get(Exam, world["exam"]).closes_at == CLOSES
    for view in (busy, free):
        assert fetch(engine, view.id).deadline_at == view.deadline_at
        assert not events_of(engine, view.id)


def test_extend_whole_exam_moves_close_time_and_every_running_attempt(engine, world):
    clock = Clock(OPENS + timedelta(minutes=10))
    running = [start_attempt(engine, world, clock, index=i) for i in (11, 12, 13)]
    done = start_attempt(engine, world, clock, index=14)
    with Session(engine) as db:
        service_for(db, clock).submit(done.id, world["students"][14], epoch=1, answers=FULL_MARKS, request_id="r1")
        touched = teacher_service(db, clock).extend_exam(world["exam"], minutes=10, teacher_id=world["teacher"], reason=TEACHER_REASON)
    assert touched == 3
    for v in running:
        assert fetch(engine, v.id).deadline_at == v.deadline_at + timedelta(minutes=10)
        assert any(e.type == "teacher_extend_exam" for e in events_of(engine, v.id))
    assert fetch(engine, done.id).deadline_at == done.deadline_at  # em đã nộp không bị đổi
    # em vào muộn sau giờ đóng cũ vẫn vào được nhờ giờ đóng mới
    after_old_close = Clock(CLOSES + timedelta(minutes=5))
    late = start_attempt(engine, world, after_old_close, index=15)
    assert late.deadline_at == CLOSES + timedelta(minutes=10)


# ----- buộc nộp -----
def test_force_submit_grades_saved_answers_and_locks_the_attempt(engine, world):
    clock = Clock(OPENS + timedelta(minutes=20))
    view = start_attempt(engine, world, clock, index=16)
    sid = world["students"][16]
    with Session(engine) as db:
        service_for(db, clock).sync(view.id, sid, epoch=1, base_version=0, answers={"q1": "B"})
        result = teacher_service(db, clock).force_submit(view.id, teacher_id=world["teacher"], reason="Kết thúc sớm")
        with pytest.raises(AttemptClosed) as closed:
            service_for(db, clock).sync(view.id, sid, epoch=1, base_version=1, answers={"q1": "A"})
        with pytest.raises(AttemptClosed):
            teacher_service(db, clock).force_submit(view.id, teacher_id=world["teacher"], reason="lần hai")
    assert result.status == "auto_submitted" and result.score == Decimal("0.25")
    assert closed.value.receipt_code == result.receipt_code
    row = fetch(engine, view.id)
    assert row.answers == {"q1": "B"} and row.status == "auto_submitted"
    assert count(engine, ExamGradeHistory, ExamGradeHistory.attempt_id == view.id) == 1
    assert [e.payload["receipt"] for e in events_of(engine, view.id) if e.type == "teacher_force_submit"] == [result.receipt_code]


def test_force_group_keeps_each_receipt_reason_and_grade(engine, world):
    clock = Clock(OPENS + timedelta(minutes=20))
    a, b = [start_attempt(engine, world, clock, index=i) for i in (16, 17)]
    with Session(engine) as db:
        service_for(db, clock).sync(a.id, world["students"][16], epoch=1, base_version=0, answers={"q1": "B"})
        svc = teacher_service(db, clock)
        reasons = {b.id: "Thu B", a.id: "Thu A"}
        with pytest.raises(ExamNotFound):
            svc.force_submit_group(world["exam"], world["teacher"] + 100000, reasons)
        result = svc.force_submit_group(world["exam"], world["teacher"], reasons)
        assert result[a.id].score == Decimal("0.25") and result[b.id].score == 0
        assert result[a.id].receipt_code != result[b.id].receipt_code
        again = svc.force_submit_group(world["exam"], world["teacher"], reasons)
        for aid, reason in reasons.items():
            assert isinstance(again[aid], AttemptClosed)
            assert again[aid].receipt_code == result[aid].receipt_code
            assert count(engine, ExamGradeHistory, ExamGradeHistory.attempt_id == aid) == 1
            logs = [e for e in events_of(engine, aid) if e.type == "teacher_force_submit"]
            assert len(logs) == 1 and logs[0].payload["reason"] == reason
            assert logs[0].payload["receipt"] == result[aid].receipt_code


def test_force_group_rolls_back_on_write_error(engine, world, monkeypatch):
    clock = Clock(OPENS + timedelta(minutes=20))
    ids = [start_attempt(engine, world, clock, index=i).id for i in (16, 17)]
    with Session(engine) as db:
        svc = teacher_service(db, clock)
        write = svc.attempts.repo.finalize_saved_batch

        def fail(*args):
            write(*args)
            raise RuntimeError("rollback test")

        monkeypatch.setattr(svc.attempts.repo, "finalize_saved_batch", fail)
        with pytest.raises(RuntimeError, match="rollback test"):
            svc.force_submit_group(world["exam"], world["teacher"], dict.fromkeys(ids, "Thu bài"))
    for aid in ids:
        assert fetch(engine, aid).status == "in_progress"
        assert count(engine, ExamGradeHistory, ExamGradeHistory.attempt_id == aid) == 0
        assert not any(e.type == "teacher_force_submit" for e in events_of(engine, aid))


@pytest.mark.parametrize("grouped", [False, True])
def test_force_submit_racing_with_the_students_own_submit_grades_once(engine, world, grouped):
    clock = Clock(OPENS + timedelta(minutes=20))
    view = start_attempt(engine, world, clock, index=17)
    sid = world["students"][17]

    def work(svc, i):
        if i == 0:
            return svc.submit(view.id, sid, epoch=1, answers=FULL_MARKS, request_id="r1")
        if grouped:
            outcome = TeacherControlService(svc).force_submit_group(
                world["exam"], world["teacher"], {view.id: "cùng lúc"}
            )[view.id]
            if isinstance(outcome, Exception):
                raise outcome
            return outcome
        return TeacherControlService(svc).force_submit(view.id, teacher_id=world["teacher"], reason="cùng lúc")

    results = run_parallel(engine, clock, 4, work)
    assert all(isinstance(e, AttemptClosed) for e in errs(results))
    assert len(oks(results)) >= 1
    assert count(engine, ExamGradeHistory, ExamGradeHistory.attempt_id == view.id) == 1
    assert fetch(engine, view.id).status in ("submitted", "auto_submitted")


# ----- mở lại lượt đã bị tự chốt -----
def test_reopen_retires_pending_copy_before_new_submission(engine, world):
    clock = Clock(OPENS + timedelta(minutes=20))
    view = start_attempt(engine, world, clock, index=18)
    sid = world["students"][18]
    with Session(engine) as db:
        control = teacher_service(db, clock)
        control.force_submit(view.id, teacher_id=world["teacher"], reason=TEACHER_REASON)
        result = service_for(db, clock).submit(view.id, sid, epoch=1, answers={"q1": "A"}, request_id="old")
        assert result.late
        old, = MonitorService(MonitorRepository(db)).late_submissions(world["exam"], world["teacher"])
        control.reopen_attempt(view.id, minutes=20, teacher_id=world["teacher"], reason=TEACHER_REASON)
        new = service_for(db, clock).submit(view.id, sid, epoch=2, answers=FULL_MARKS, request_id="new")
        with pytest.raises(InvalidTeacherAction):
            control.decide_late_submission(world["exam"], old.late_id, teacher_id=world["teacher"],
                                           accept=True, reason=TEACHER_REASON)
        row = fetch(engine, view.id)
        assert row.score == new.score and row.answers == FULL_MARKS and row.receipt_code == new.receipt_code
        archived, = MonitorService(MonitorRepository(db)).late_submissions(world["exam"], world["teacher"])
        assert archived.decision == "rejected"


def test_reopen_after_system_close_keeps_answers_and_cuts_off_old_device(engine, world):
    clock = Clock(OPENS + timedelta(minutes=20))
    view = start_attempt(engine, world, clock, index=18, device="may-a")
    sid = world["students"][18]
    with Session(engine) as db:
        service_for(db, clock).sync(view.id, sid, epoch=1, base_version=0, answers={"q1": "B"})
        closed = teacher_service(db, clock).force_submit(view.id, teacher_id=world["teacher"], reason="Em bị văng, hệ thống chốt")
        later = Clock(OPENS + timedelta(minutes=30))
        deadline = teacher_service(db, later).reopen_attempt(view.id, minutes=25, teacher_id=world["teacher"], reason="Cô cho làm tiếp")
        svc = service_for(db, later)
        with pytest.raises(EpochMismatch):
            svc.sync(view.id, sid, epoch=1, base_version=1, answers={"q1": "C"})  # máy cũ không ghi đè được
        row = fetch(engine, view.id)
        assert (row.status, row.write_epoch, row.answers, row.receipt_code, row.score) == ("in_progress", 2, {"q1": "B"}, None, None)
        assert deadline == later.now + timedelta(minutes=25)
        assert svc.sync(view.id, sid, epoch=2, base_version=row.answers_version, answers=FULL_MARKS) == row.answers_version + 1
        final = svc.submit(view.id, sid, epoch=2, answers=FULL_MARKS, request_id="r2")
    assert final.receipt_code != closed.receipt_code and final.score == Decimal("1.75")
    assert count(engine, ExamGradeHistory, ExamGradeHistory.attempt_id == view.id) == 2  # lịch sử chấm giữ cả hai lần
    reopen_log = [e for e in events_of(engine, view.id) if e.type == "teacher_reopen"]
    assert reopen_log[0].payload["previous_receipt"] == closed.receipt_code


def test_reopen_is_refused_for_self_submitted_and_for_running_attempts(engine, world):
    clock = Clock(OPENS + timedelta(minutes=20))
    done = start_attempt(engine, world, clock, index=19)
    running = start_attempt(engine, world, clock, index=20)
    with Session(engine) as db:
        service_for(db, clock).submit(done.id, world["students"][19], epoch=1, answers=FULL_MARKS, request_id="r1")
        with pytest.raises(InvalidTeacherAction):
            teacher_service(db, clock).reopen_attempt(done.id, minutes=10, teacher_id=world["teacher"], reason=TEACHER_REASON)
        with pytest.raises(InvalidTeacherAction):
            teacher_service(db, clock).reopen_attempt(running.id, minutes=10, teacher_id=world["teacher"], reason=TEACHER_REASON)
        with pytest.raises(ExamNotFound):
            teacher_service(db, clock).reopen_attempt(10**9, minutes=10, teacher_id=world["teacher"], reason=TEACHER_REASON)
    assert fetch(engine, done.id).status == "submitted"


# ----- mở lượt mới -----
def test_cannot_reopen_an_older_attempt_or_force_submit_after_cancel(engine, world):
    clock = Clock(OPENS + timedelta(minutes=10))
    view = start_attempt(engine, world, clock, index=18)
    with Session(engine) as db:
        svc = teacher_service(db, clock)
        args = {"teacher_id": world["teacher"], "reason": TEACHER_REASON}
        svc.force_submit(view.id, **args)
        current = svc.open_extra_attempt(world["exam"], world["students"][18], **args)
        with pytest.raises(InvalidTeacherAction):
            svc.reopen_attempt(view.id, minutes=5, **args)
        svc.cancel_exam(world["exam"], **args)
        with pytest.raises(InvalidTeacherAction):
            svc.force_submit(current, **args)
    assert fetch(engine, view.id).status == "auto_submitted"
    assert fetch(engine, current).status == "in_progress"


def test_extra_attempt_requires_the_current_one_to_be_finished(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    sid = world["students"][21]
    with Session(engine) as db:
        with pytest.raises(InvalidTeacherAction):  # chưa vào thi
            teacher_service(db, clock).open_extra_attempt(world["exam"], sid, teacher_id=world["teacher"], reason=TEACHER_REASON)
    view = start_attempt(engine, world, clock, index=21)
    with Session(engine) as db:
        with pytest.raises(InvalidTeacherAction):  # đang làm
            teacher_service(db, clock).open_extra_attempt(world["exam"], sid, teacher_id=world["teacher"], reason=TEACHER_REASON)
        service_for(db, clock).submit(view.id, sid, epoch=1, answers=FULL_MARKS, request_id="r1")
        new_id = teacher_service(db, clock).open_extra_attempt(world["exam"], sid, teacher_id=world["teacher"], reason=TEACHER_REASON, minutes=30)
    row = fetch(engine, new_id)
    assert (row.attempt_no, row.status, row.answers, row.granted_by, row.grant_reason) == (2, "in_progress", {}, world["teacher"], TEACHER_REASON)
    assert row.deadline_at == clock.now + timedelta(minutes=30)
    assert row.shuffle_seed is not None
    resumed = start_attempt(engine, world, clock, index=21)
    assert resumed.id == new_id and resumed.answers == {}  # em vào lại thấy lượt mới, đáp án trống
    assert fetch(engine, view.id).answers == FULL_MARKS  # lượt cũ còn nguyên
    assert any(e.type == "teacher_grant" and e.payload["previous_attempt_id"] == view.id for e in events_of(engine, new_id))


def test_open_extra_attempt_rechecks_exam_after_cancellation_commits(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    student_id = world["students"][0]
    first = start_attempt(engine, world, clock)
    with Session(engine) as db:
        service_for(db, clock).submit(first.id, student_id, epoch=1, answers=FULL_MARKS, request_id="before-cancel")

    class CancelBeforeAttemptLock(MonitorRepository):
        def lock_student_attempts(self, exam_id, student_id):
            with Session(engine) as cancel_db:
                teacher_service(cancel_db, clock).cancel_exam(exam_id, teacher_id=world["teacher"], reason="Hủy")
            return super().lock_student_attempts(exam_id, student_id)

    with Session(engine) as db:
        control = TeacherControlService(service_for(db, clock), CancelBeforeAttemptLock(db))
        with pytest.raises(InvalidTeacherAction, match="không còn mở"):
            control.open_extra_attempt(world["exam"], student_id, teacher_id=world["teacher"])
    with Session(engine) as db:
        assert db.get(Exam, world["exam"]).status == "cancelled"
        assert list(db.scalars(select(ExamAttempt.id).where(
            ExamAttempt.exam_id == world["exam"], ExamAttempt.student_id == student_id,
        ))) == [first.id]


def test_double_clicking_open_extra_attempt_creates_exactly_one(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    sid = world["students"][22]
    view = start_attempt(engine, world, clock, index=22)
    with Session(engine) as db:
        service_for(db, clock).submit(view.id, sid, epoch=1, answers=FULL_MARKS, request_id="r1")
    results = run_parallel(
        engine, clock, 8,
        lambda svc, i: TeacherControlService(svc).open_extra_attempt(world["exam"], sid, teacher_id=world["teacher"], reason="bấm nhiều lần"),
    )
    assert len(oks(results)) == 1
    assert all(isinstance(e, InvalidTeacherAction) for e in errs(results))
    assert count(engine, ExamAttempt, ExamAttempt.exam_id == world["exam"], ExamAttempt.student_id == sid) == 2


def test_extra_attempt_refused_for_non_participant_and_unpublished_exam(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    with Session(engine) as db:
        with pytest.raises(InvalidTeacherAction):
            teacher_service(db, clock).open_extra_attempt(world["exam"], world["teacher"], teacher_id=world["teacher"], reason=TEACHER_REASON)
        with pytest.raises(ExamNotFound):
            teacher_service(db, clock).open_extra_attempt(10**9, world["students"][0], teacher_id=world["teacher"], reason=TEACHER_REASON)


# ----- sự kiện từ trình duyệt -----
def test_events_are_recorded_deduplicated_and_filtered(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    view = start_attempt(engine, world, clock, index=23)
    sid = world["students"][23]
    batch = [
        {"type": "visibility_hidden", "seq": 1, "offset_ms": 1000},
        {"type": "visibility_visible", "seq": 2, "offset_ms": 4000, "payload": {"away_ms": 3000}},
        {"type": "khong-ton-tai", "seq": 3},  # loại sự kiện lạ bị bỏ
        {"type": "paste", "seq": 4, "payload": {"blob": "x" * 5000}},  # payload quá lớn bị bỏ
        {"type": "fullscreen_exit", "seq": 5},
    ]
    with Session(engine) as db:
        svc = service_for(db, clock)
        assert svc.record_events(view.id, sid, batch) == 3
        assert svc.record_events(view.id, sid, batch) == 0  # gửi lại cả lô (sendBeacon thử lại) vô hại
        assert svc.record_events(view.id, sid, [{"type": "online", "seq": 6}]) == 1
    types = [e.type for e in events_of(engine, view.id)]
    assert types == ["visibility_hidden", "visibility_visible", "fullscreen_exit", "online"]


def test_events_are_capped_per_request_and_per_attempt(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    view = start_attempt(engine, world, clock, index=24)
    sid = world["students"][24]
    with Session(engine) as db:
        svc = service_for(db, clock)
        flood = [{"type": "blur", "seq": i} for i in range(1, 121)]
        assert svc.record_events(view.id, sid, flood) == 50  # tối đa 50 mỗi lô
    assert count(engine, ExamAttemptEvent, ExamAttemptEvent.attempt_id == view.id) == 50


def test_events_of_another_student_are_refused(engine, world):
    clock = Clock(OPENS + timedelta(minutes=5))
    view = start_attempt(engine, world, clock, index=25)
    with Session(engine) as db:
        with pytest.raises(NotAllowedToEnter):
            service_for(db, clock).record_events(view.id, world["students"][26], [{"type": "blur", "seq": 1}])
    assert count(engine, ExamAttemptEvent, ExamAttemptEvent.attempt_id == view.id) == 0


def test_repository_never_shortens_a_deadline_or_touches_a_finished_attempt(engine, world):
    """Lớp bảo vệ thứ hai ở câu UPDATE: dù service có lỗi, hạn nộp không bị rút ngắn và bài đã nộp không bị đụng."""
    clock = Clock(OPENS + timedelta(minutes=5))
    view = start_attempt(engine, world, clock, index=27)
    done = start_attempt(engine, world, clock, index=28)
    with Session(engine) as db:
        service_for(db, clock).submit(done.id, world["students"][28], epoch=1, answers=FULL_MARKS, request_id="r1")
        repo = MonitorRepository(db)
        assert repo.extend_attempt_deadline(view.id, view.deadline_at - timedelta(minutes=10)) == 0
        assert repo.extend_attempt_deadline(view.id, view.deadline_at) == 0  # bằng hạn cũ cũng không đổi
        assert repo.extend_attempt_deadline(done.id, done.deadline_at + timedelta(hours=1)) == 0
        assert repo.reopen_attempt(done.id, done.deadline_at + timedelta(hours=1)) == 0  # chỉ mở lại lượt bị tự chốt
        db.rollback()
    assert fetch(engine, view.id).deadline_at == view.deadline_at
    assert fetch(engine, done.id).status == "submitted"


# ----- quyền sở hữu: giáo viên khác không xem, không thao tác được -----
@pytest.fixture
def other_teacher(engine):
    with Session(engine) as db:
        user = User(full_name="gv khác", phone_number=f"t{uuid.uuid4().hex[:12]}", hashed_password="x", role=UserRole.TEACHER)
        db.add(user)
        db.commit()
        teacher_id = user.id
    yield teacher_id
    with Session(engine) as db:
        db.query(User).filter(User.id == teacher_id).delete()
        db.commit()


def test_another_teacher_cannot_see_or_touch_the_exam(engine, world, other_teacher):
    clock = Clock(OPENS + timedelta(minutes=5))
    running = start_attempt(engine, world, clock, index=29)
    done = start_attempt(engine, world, clock, index=30)
    with Session(engine) as db:
        service_for(db, clock).submit(done.id, world["students"][30], epoch=1, answers=FULL_MARKS, request_id="r1")
    with Session(engine) as db:
        exam_before = db.get(Exam, world["exam"]).closes_at
    actions = {
        "overview": lambda db: MonitorService(MonitorRepository(db), now_fn=clock).overview(world["exam"], other_teacher),
        "extend_attempt": lambda db: teacher_service(db, clock).extend_attempt(running.id, minutes=10, teacher_id=other_teacher, reason=TEACHER_REASON),
        "extend_exam": lambda db: teacher_service(db, clock).extend_exam(world["exam"], minutes=10, teacher_id=other_teacher, reason=TEACHER_REASON),
        "force_submit": lambda db: teacher_service(db, clock).force_submit(running.id, teacher_id=other_teacher, reason=TEACHER_REASON),
        "reopen": lambda db: teacher_service(db, clock).reopen_attempt(done.id, minutes=10, teacher_id=other_teacher, reason=TEACHER_REASON),
        "extra_attempt": lambda db: teacher_service(db, clock).open_extra_attempt(world["exam"], world["students"][30], teacher_id=other_teacher, reason=TEACHER_REASON),
    }
    for name, action in actions.items():
        with Session(engine) as db:
            with pytest.raises(ExamNotFound):
                action(db)
    after = fetch(engine, running.id)
    assert (after.status, after.deadline_at) == ("in_progress", running.deadline_at)
    assert fetch(engine, done.id).status == "submitted"
    assert count(engine, ExamAttempt, ExamAttempt.exam_id == world["exam"], ExamAttempt.student_id == world["students"][30]) == 1
    with Session(engine) as db:
        assert db.get(Exam, world["exam"]).closes_at == exam_before
    assert all(not e.type.startswith("teacher_") for e in events_of(engine, running.id))
