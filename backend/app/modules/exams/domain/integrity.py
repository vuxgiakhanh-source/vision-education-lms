"""Đánh giá mức "cần để ý" của một em từ các bộ đếm trình duyệt báo về. Hàm thuần.

Kết quả chỉ là gợi ý để cô xem lại, KHÔNG bao giờ tự trừ điểm, khóa bài hay buộc nộp. Bộ đếm do trình duyệt
tự báo nên có thể thiếu (em tắt JavaScript, mất mạng) hoặc thừa (máy chậm, thông báo hệ thống chiếm màn hình).

Ngưỡng dưới đây là mặc định tạm, người dùng chưa chốt. Đổi ngưỡng ở đúng chỗ này; giao diện học sinh có
cảnh báo riêng ở frontend/src/features/student/exams/room/integrityConfig.ts.
"""

from __future__ import annotations

from dataclasses import dataclass, field

OK = "ok"
WARNING = "warning"
FLAGGED = "flagged"

# Đánh dấu đỏ khi chạm MỘT trong các ngưỡng này.
FLAG_AWAY_COUNT = 3
FLAG_AWAY_MS = 30_000
FLAG_FULLSCREEN_EXIT_COUNT = 3
# Mất mạng thường do đường truyền, không phải gian lận: chỉ nhắc (vàng), không bao giờ đánh dấu đỏ.
WARN_OFFLINE_COUNT = 3


@dataclass(frozen=True)
class Integrity:
    status: str
    reasons: list[str] = field(default_factory=list)


def _seconds(ms: int) -> str:
    return f"{ms // 1000} giây"


def assess(*, away_count: int, away_ms: int, fullscreen_exit_count: int, offline_count: int) -> Integrity:
    away_count, away_ms = max(away_count or 0, 0), max(away_ms or 0, 0)
    fullscreen_exit_count, offline_count = max(fullscreen_exit_count or 0, 0), max(offline_count or 0, 0)

    flags: list[str] = []
    if away_count >= FLAG_AWAY_COUNT:
        flags.append(f"Rời màn hình thi {away_count} lần (ngưỡng {FLAG_AWAY_COUNT}).")
    if away_ms >= FLAG_AWAY_MS:
        flags.append(f"Rời màn hình thi tổng {_seconds(away_ms)} (ngưỡng {_seconds(FLAG_AWAY_MS)}).")
    if fullscreen_exit_count >= FLAG_FULLSCREEN_EXIT_COUNT:
        flags.append(f"Thoát toàn màn hình {fullscreen_exit_count} lần (ngưỡng {FLAG_FULLSCREEN_EXIT_COUNT}).")

    notes: list[str] = []
    away_flagged = away_count >= FLAG_AWAY_COUNT or away_ms >= FLAG_AWAY_MS
    if (away_count or away_ms) and not away_flagged:
        notes.append(f"Rời màn hình thi {away_count} lần, tổng {_seconds(away_ms)}.")
    if fullscreen_exit_count and fullscreen_exit_count < FLAG_FULLSCREEN_EXIT_COUNT:
        notes.append(f"Thoát toàn màn hình {fullscreen_exit_count} lần.")
    if offline_count >= WARN_OFFLINE_COUNT:
        notes.append(f"Mất mạng {offline_count} lần.")

    if flags:
        return Integrity(FLAGGED, flags + notes)
    if notes:
        return Integrity(WARNING, notes)
    return Integrity(OK)
