"""Chốt các lượt thi đã quá hạn (học sinh bỏ ngang, mất mạng lúc hết giờ).

Chạy một lần rồi thoát, để systemd timer gọi lại (deploy/systemd/lms-sweeper.timer):
    cd backend && python -m scripts.sweep_attempts
Hoặc chạy lặp khi phát triển:
    python -m scripts.sweep_attempts --loop 1

Tự mở phiên DB bằng get_session_factory(), không dùng DbSession của request. Chạy nhiều bản cùng lúc vẫn an toàn:
mỗi lượt chỉ một người quét khóa được (SELECT ... FOR UPDATE SKIP LOCKED). Lượt lỗi được ghi log và bỏ qua.
"""

import argparse
import math
import time

from app.core.logger import logger
from app.core.changes import publish
from app.database.database import get_session_factory
from app.modules.classes.teacher.attendance.repository import TeacherAttendanceRepository
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.classes.teacher.overview.repository import ClassOverviewRepository
from app.modules.classes.teacher.overview.service import ClassOverviewService
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService
from app.modules.schedule.student.temporary_transfers.repository import TemporaryTransferRepository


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


def finalize_attendance_once() -> int:
    with get_session_factory()() as db:
        closed = TeacherAttendanceService(TeacherAttendanceRepository(db), TemporaryTransferRepository(db)).finalize_due_attendance()
    if closed:
        publish(("schedule", "reports"))
    return closed


def release_expired_classes_once() -> int:
    with get_session_factory()() as db:
        released = ClassOverviewService(ClassOverviewRepository(db)).release_expired()
    if released:
        publish(("classes", "schedule", "roster", "directory", "reports"))
    return released


def main() -> int:
    parser = argparse.ArgumentParser(description="Chốt lượt thi quá hạn và điểm danh buổi đã kết thúc.")
    parser.add_argument("--loop", type=float, default=0, help="chạy lặp, nghỉ N giây giữa hai lần (0 = chạy một lần)")
    args = parser.parse_args()
    if not math.isfinite(args.loop) or args.loop < 0:
        parser.error("--loop phải là số giây hữu hạn và không âm")
    while True:
        failed = False
        try:
            finalized = sweep_once()
            if finalized:
                logger.info("Đã tự chốt {} lượt thi quá hạn.", finalized)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét chốt lượt thi lỗi: {}: {}", type(exc).__name__, exc)
            failed = True
        try:
            closed = finalize_attendance_once()
            if closed:
                logger.info("Đã chốt điểm danh {} buổi học.", closed)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét chốt điểm danh lỗi: {}: {}", type(exc).__name__, exc)
            failed = True
        try:
            released = release_expired_classes_once()
            if released:
                logger.info("Đã trả học sinh của {} lớp hết hạn về Chưa xếp lớp.", released)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét lớp hết hạn lỗi: {}: {}", type(exc).__name__, exc)
            failed = True
        if not args.loop:
            return int(failed)
        time.sleep(args.loop)


if __name__ == "__main__":
    raise SystemExit(main())
