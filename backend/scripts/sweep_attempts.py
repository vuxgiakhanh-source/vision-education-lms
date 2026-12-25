"""Chốt các lượt thi và lượt tự luyện đã quá hạn (học sinh bỏ ngang, mất mạng lúc hết giờ).

Chạy một lần rồi thoát, để systemd timer gọi lại (deploy/systemd/lms-sweeper.timer):
    cd backend && python -m scripts.sweep_attempts
Hoặc chạy lặp khi phát triển:
    python -m scripts.sweep_attempts --loop 1

Tự mở phiên DB bằng get_session_factory(), không dùng DbSession của request. Chạy nhiều bản cùng lúc vẫn an toàn:
mỗi lượt chỉ một người quét khóa được (SELECT ... FOR UPDATE SKIP LOCKED). Lượt lỗi được ghi log và bỏ qua.
"""

import argparse
import math
import os
import signal
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Thread

from sqlalchemy import delete, select, update

from app.models.admin import AuditEntry
from app.models.auth_session import RefreshToken

from app.core.changes import notice_source_versions, publish
from app.core.clock import center_local_now
from app.core.config import settings
from app.core.logger import logger
from app.database.database import get_worker_session_factory as get_session_factory
from app.modules.classes.teacher.attendance.repository import (
    TeacherAttendanceRepository,
)
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.classes.teacher.overview.repository import ClassOverviewRepository
from app.modules.classes.teacher.overview.service import ClassOverviewService
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from app.modules.exams.teacher.monitor.repository import MonitorRepository
from app.modules.notifications.push.repository import PushRepository
from app.modules.notifications.push.service import PushDispatcher
from app.modules.notifications.student import due_notices, results_released
from app.modules.notifications.teacher import automatic_results, due_teacher_notices
from app.modules.practice.student.repository import StudentPracticeRepository
from app.modules.practice.student.service import StudentPracticeService
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)


def sweep_once() -> int:
    committed = False

    def record_commit(_count: int) -> None:
        nonlocal committed
        committed = True

    try:
        with get_session_factory()() as db:
            return AttemptService(AttemptRepository(db)).sweep(after_commit=record_commit)
    finally:
        if committed:
            publish(("exams", "monitor", "reports"))


def publish_due_results_once() -> int:
    now = center_local_now()
    with get_session_factory()() as db:
        exams = MonitorRepository(db).lock_due_results(now)
        for exam in exams:
            exam.results_visible_at = now.replace(microsecond=0)
            results_released(db, exam)
            automatic_results(db, exam, now)
            exam.results_scheduled_at = None
            exam.version += 1
        if exams:
            db.commit()
    if exams:
        publish(("exams", "monitor", "reports"))
    return len(exams)


def send_due_notices_once():
    with get_session_factory()() as db, db.begin():
        due_notices(db, center_local_now())
    with get_session_factory()() as db, db.begin():
        due_teacher_notices(db, center_local_now())


def refresh_changed_notices(previous):
    # Capture the baseline before SQL: a commit during this scan is picked up next tick.
    current = notice_source_versions()
    changed = {key for key, value in current.items() if previous.get(key) != value}
    if changed:
        if changed <= {"integrity", "monitor"}:
            with get_session_factory()() as db, db.begin():
                due_teacher_notices(db, center_local_now(), exam_only=True)
        else:
            send_due_notices_once()
    return current


def sweep_practice_once() -> int:
    batch_size = 100
    total = 0
    with get_session_factory()() as db:
        service = StudentPracticeService(StudentPracticeRepository(db))
        for _ in range(8):
            count, students = service.sweep_expired_batch(batch_size)
            if students:
                publish(tuple(f"practice-{student_id}" for student_id in students))
            total += count
            if count < batch_size:
                break
    return total


def finalize_attendance_once() -> int:
    with get_session_factory()() as db:
        service = TeacherAttendanceService(TeacherAttendanceRepository(db), TemporaryTransferRepository(db))
        return service.finalize_due_attendance(on_committed=lambda: publish(("schedule", "reports")))


def release_expired_classes_once() -> int:
    with get_session_factory()() as db:
        service = ClassOverviewService(ClassOverviewRepository(db))
        return service.release_expired(
            on_committed=lambda: publish(("classes", "schedule", "roster", "directory", "reports")),
        )


def _sweep_practice_and_report() -> bool:
    try:
        finalized = sweep_practice_once()
        if finalized:
            logger.info("Đã tự chốt {} lượt tự luyện quá hạn.", finalized)
        return True
    except Exception as exc:  # noqa: BLE001 - lần sau thử lại
        logger.error("Quét chốt lượt tự luyện lỗi: {}", type(exc).__name__)
        return False


def push_notices(interval, stopping):
    """Luồng riêng: máy chủ đẩy của Google hoặc Apple chậm không được làm trễ việc chốt bài thi."""
    with PushDispatcher(get_session_factory(), PushRepository) as dispatcher:
        while True:
            more = False
            try:
                more = dispatcher.dispatch_once(center_local_now(), stopping)
            except Exception as exc:  # noqa: BLE001 - lần sau thử lại
                logger.error("Không gửi được thông báo đẩy. ({})", type(exc).__name__)
            if not interval or stopping():
                return
            if not more:
                time.sleep(1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Chốt lượt thi quá hạn và điểm danh buổi đã kết thúc.")
    parser.add_argument("--loop", type=float, default=0, help="chạy lặp, nghỉ N giây giữa hai lần (0 = chạy một lần)")
    args = parser.parse_args()
    if not math.isfinite(args.loop) or args.loop < 0:
        parser.error("--loop phải là số giây hữu hạn và không âm")
    # As PID 1 in a container Python needs an explicit SIGTERM handler.
    # Never interrupt a commit or its subsequent notification.
    stopping = False

    def stop(_signum, _frame):
        nonlocal stopping
        stopping = True

    previous = signal.signal(signal.SIGTERM, stop)
    pusher = Thread(target=push_notices, args=(args.loop, lambda: stopping), name="push", daemon=True)
    try:
        if settings.web_push_private_key and args.loop:
            pusher.start()
        with ThreadPoolExecutor(max_workers=1, thread_name_prefix="practice-sweep") as workers:
            result = _run_loop(workers, args.loop, lambda: stopping)
        if settings.web_push_private_key and not args.loop:
            push_notices(0, lambda: stopping)
        return result
    finally:
        stopping = True
        if pusher.is_alive():
            pusher.join(12)
        signal.signal(signal.SIGTERM, previous)


def cleanup_history(factory, now, audit_days=0, batch=500):
    """Bound each transaction. Rotation preserves expiry and always points to a larger id."""
    cutoff = now - timedelta(days=1)
    with factory.begin() as db:
        ids = list(db.scalars(select(RefreshToken.id).where(
            RefreshToken.expires_at < cutoff,
        ).order_by(RefreshToken.id).limit(batch)))
        if ids:
            # Break links within expired chains before deleting (MySQL checks FKs per row).
            db.execute(update(RefreshToken).where(RefreshToken.id.in_(ids)).values(replaced_by_id=None))
            db.execute(delete(RefreshToken).where(RefreshToken.id.in_(ids)))
    audit_ids = []
    if audit_days > 0:
        with factory.begin() as db:
            audit_ids = list(db.scalars(select(AuditEntry.id).where(
                AuditEntry.at < now - timedelta(days=audit_days),
            ).order_by(AuditEntry.at, AuditEntry.id).limit(batch)))
            if audit_ids:
                db.execute(delete(AuditEntry).where(AuditEntry.id.in_(audit_ids)))
    return len(ids), len(audit_ids)


def _run_loop(workers: ThreadPoolExecutor, interval: float, stopping) -> int:
    next_reminder = 0.0
    next_metrics = 0.0
    next_cleanup = 0.0
    metrics_ok = True
    revisions = {}
    while not stopping():
        # Tự luyện dùng giao dịch riêng, có thể hoàn tất ngay cả khi phòng thi đang chốt nhiều lượt.
        practice = workers.submit(_sweep_practice_and_report)
        failed = False
        try:
            finalized = sweep_once()
            if finalized:
                logger.info("Đã tự chốt {} lượt thi quá hạn.", finalized)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét chốt lượt thi lỗi: {}", type(exc).__name__)
            failed = True
        try:
            published = publish_due_results_once()
            if published:
                logger.info("Đã công bố kết quả {} kỳ thi đến giờ.", published)
        except Exception as exc:  # noqa: BLE001 - lần sau thử lại
            logger.error("Quét lịch công bố kết quả lỗi: {}", type(exc).__name__)
            failed = True
        try:
            if time.monotonic() >= next_reminder:
                baseline = notice_source_versions()
                send_due_notices_once()
                revisions = baseline
                next_reminder = time.monotonic() + 30
        except Exception as exc:
            logger.error("Không thể gửi lời nhắc theo giờ. ({})", type(exc).__name__)
            failed = True
        try:
            closed = finalize_attendance_once()
            if closed:
                logger.info("Đã chốt điểm danh {} buổi học.", closed)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét chốt điểm danh lỗi: {}", type(exc).__name__)
            failed = True
        try:
            released = release_expired_classes_once()
            if released:
                logger.info("Đã trả học sinh của {} lớp hết hạn về Chưa xếp lớp.", released)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét lớp hết hạn lỗi: {}", type(exc).__name__)
            failed = True
        practice_succeeded = practice.result()
        metrics_ok = metrics_ok and not failed and practice_succeeded
        if __name__ == "__main__" and time.monotonic() >= next_cleanup:
            next_cleanup = time.monotonic() + 3600
            try:
                days = int(os.getenv("AUDIT_RETENTION_DAYS", "0"))
                counts = cleanup_history(get_session_factory(), center_local_now(), days)
                if max(counts) == 500:
                    next_cleanup = time.monotonic() + 60
            except Exception as exc:
                logger.error("Không dọn được lịch sử. ({})", type(exc).__name__)
        if __name__ == "__main__" and time.monotonic() >= next_metrics:
            next_metrics = time.monotonic() + 30
            try:
                from app.modules.admin.monitor.repository import sample_system
                sample_system(get_session_factory(), metrics_ok)
                metrics_ok = True
            except Exception as exc:
                logger.error("Không lưu được trạng thái Sweeper. ({})", type(exc).__name__)
        if not interval or stopping():
            return int(failed or not practice_succeeded)
        # Bound shutdown latency even for installations with long scan intervals.
        deadline = time.monotonic() + interval
        remaining = interval
        watch_changes = True
        while remaining > 0 and not stopping():
            time.sleep(min(remaining, 0.25))
            if watch_changes and not stopping():
                try:
                    revisions = refresh_changed_notices(revisions)
                except Exception as exc:
                    logger.error("Không thể cập nhật chuông sau thay đổi. ({})", type(exc).__name__)
                    # Retry on the next full scan rather than spinning on a broken DB.
                    watch_changes = False
            remaining = deadline - time.monotonic()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
