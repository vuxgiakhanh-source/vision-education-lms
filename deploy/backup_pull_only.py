"""Lệnh ép cho khóa SSH của tác vụ sao lưu Windows: chỉ liệt kê và tải khối sao lưu, không mở được shell."""
import os
import re
import shlex
import sys

SCRIPT = "vision-lms-live/ops/daily/vps_daily.py"


def allowed(command):
    try:
        parts = shlex.split(command)
    except ValueError:
        return None
    if parts[:3] != ["python3", "-B", SCRIPT]:
        return None
    action, ids = parts[3:4], parts[4:]
    if action == ["list"] and not ids:
        return parts
    if action == ["blocks"] and 1 <= len(ids) <= 64 and all(re.fullmatch(r"[0-9a-f]{64}", key) for key in ids):
        return parts
    return None


if __name__ == "__main__":
    command = allowed(os.environ.get("SSH_ORIGINAL_COMMAND", ""))
    if command is None:
        sys.exit("Khóa này chỉ dùng để lấy bản sao lưu.")
    os.execvp(command[0], command)
