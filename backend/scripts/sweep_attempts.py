"""Chốt các lượt thi đã quá hạn (học sinh bỏ ngang, mất mạng lúc hết giờ).

Chạy một lần rồi thoát, để systemd timer gọi lại mỗi 30 giây (deploy/systemd/lms-sweeper.timer):
    cd backend && python -m scripts.sweep_attempts
Hoặc chạy lặp khi phát triển:
    python -m scripts.sweep_attempts --loop 30

Tự mở phiên DB bằng get_session_factory(), không dùng DbSession của request. Chạy nhiều bản cùng lúc vẫn an toàn:
mỗi lượt chỉ một người quét khóa được (SELECT ... FOR UPDATE SKIP LOCKED). Lượt lỗi được ghi log và bỏ qua.
"""

import argparse
import time

from app.core.logger import logger
from app.database.database import get_session_factory
from app.modules.exams.attempts.repository import AttemptRepository
from app.modules.exams.attempts.service import AttemptService


def sweep_once() -> int:
    with get_session_factory()() as db:
        return AttemptService(AttemptRepository(db)).sweep()


def main() -> int:
    parser = argparse.ArgumentParser(description="Chốt các lượt thi đã quá hạn.")
    parser.add_argument("--loop", type=int, default=0, help="chạy lặp, nghỉ N giây giữa hai lần (0 = chạy một lần)")
    args = parser.parse_args()
    while True:
        try:
            finalized = sweep_once()
            if finalized:
                logger.info("Đã tự chốt {} lượt thi quá hạn.", finalized)
        except Exception as exc:  # noqa: BLE001 - lỗi DB tạm thời: ghi log, lần sau thử lại
            logger.error("Quét chốt lượt thi lỗi: {}: {}", type(exc).__name__, exc)
            if not args.loop:
                return 1
        if not args.loop:
            return 0
        time.sleep(args.loop)


if __name__ == "__main__":
    raise SystemExit(main())
