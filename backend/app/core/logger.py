import logging
import os
import sys
from contextvars import ContextVar
from pathlib import Path
from traceback import walk_tb

from loguru import logger

# Thư mục log cố định theo vị trí code (backend/logs), không theo thư mục đang chạy lệnh.
# Trước đây dùng Path("logs") nên mỗi nơi chạy uvicorn tạo ra một thư mục log riêng.
LOG_DIR = Path(os.getenv("LOG_DIR") or Path(__file__).resolve().parents[2] / "logs")

trace_id = ContextVar("trace_id", default=None)
logger.configure(patcher=lambda record: record["extra"].update(trace=trace_id.get() or "-"))
logger.remove()
# Uvicorn's default access line includes query strings. RequestLog replaces it.
logging.getLogger("uvicorn.access").disabled = True
logger.add(
    sys.stdout,
    colorize=True,
    format="{time:YYYY-MM-DD HH:mm:ss.SSS Z} | {level} | {name}:{line} | trace={extra[trace]} | {message}",
    level="INFO",
    diagnose=False,
)
# Production ghi stdout để systemd hoặc container thu log của mọi worker.
# Dev giữ tệp log cục bộ để dễ đọc khi chạy một worker.
if os.getenv("ENVIRONMENT", "development").lower() != "production" and os.getenv("VISION_STDOUT_ONLY") != "1":
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    logger.add(
        LOG_DIR / "app.log",
        format="{time:HH:mm:ss DD-MM-YYYY} | {level: <8} | {name}:{line} | trace={extra[trace]} | {message}",
        level="INFO",
        rotation="10 MB",
        retention="10 days",
        compression="zip",
        encoding="utf-8",
        diagnose=False,
        enqueue=True,
    )
    logger.add(
        LOG_DIR / "error.log",
        format="{time:HH:mm:ss DD-MM-YYYY} | {level: <8} | {name}:{line} | trace={extra[trace]} | {message}",
        level="ERROR",
        rotation="10 MB",
        retention="30 days",
        compression="zip",
        backtrace=True,
        diagnose=False,
        encoding="utf-8",
        enqueue=True,
    )


def log_unhandled_request(method: str, route: str, error: Exception) -> None:
    locations = " -> ".join(
        f"{Path(frame.f_code.co_filename).name}:{line}"
        for frame, line in walk_tb(error.__traceback__)
    )
    logger.error("Unhandled {} on {} {} [{}]", type(error).__name__, method, route, locations)
