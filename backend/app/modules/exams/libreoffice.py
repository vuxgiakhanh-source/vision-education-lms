"""Chạy LibreOffice (soffice) không giao diện để chuyển tệp Word và ảnh Office (WMF/EMF).

Tệp đề là dữ liệu không tin cậy, nên mỗi lượt chạy:
- có thư mục làm việc và hồ sơ (UserInstallation) riêng, xóa sau khi xong;
- bị giới hạn thời gian; quá hạn thì giết cả cây tiến trình (soffice.exe sinh soffice.bin);
- chỉ một lượt một lúc trên cả máy: khóa trong tiến trình + khóa tệp giữa các worker uvicorn.

Kết quả chuyển đổi được lưu đệm dưới <storage_root>/_derived/<sha256 của tệp nguồn>/; cùng nội dung thì dùng chung.
Module chỉ ném lỗi thuần Python (OfficeConverter*); router đổi sang mã HTTP.
"""

import hashlib
import os
import re
import shutil
import signal
import subprocess
import time
from collections.abc import Iterator, Sequence
from contextlib import contextmanager
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import BoundedSemaphore

from app.core.config import settings

DERIVED_DIRNAME = "_derived"
# Chờ tối đa bấy nhiêu giây để tới lượt dùng soffice; quá thì báo bận cho người dùng thử lại.
BUSY_WAIT_SECONDS = 15.0

_SHA256 = re.compile(r"[0-9a-f]{64}")
_SOFFICE_SLOT = BoundedSemaphore(1)
_WINDOWS_PATHS = (
    r"C:\Program Files\LibreOffice\program\soffice.exe",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
)
_POSIX_PATHS = (
    "/usr/bin/soffice",
    "/usr/lib/libreoffice/program/soffice",
    "/usr/local/bin/soffice",
    "/opt/libreoffice/program/soffice",
)


class OfficeConverterError(Exception):
    """Lỗi chung của bộ chuyển đổi. `detail` là nội dung phản hồi cho giao diện."""

    code = "preview_failed"
    default_message = "Không tạo được bản xem trước của tệp Word."

    def __init__(self, message: str = "") -> None:
        super().__init__(message or self.default_message)

    @property
    def detail(self) -> dict:
        return {"code": self.code, "message": str(self)}


class OfficeConverterUnavailable(OfficeConverterError):
    code = "preview_unavailable"
    default_message = "Máy chủ chưa cài bộ chuyển đổi Word (LibreOffice)."


class OfficeConverterBusy(OfficeConverterError):
    code = "preview_busy"
    default_message = "Bộ chuyển đổi Word đang bận. Hãy thử lại sau ít phút."


class OfficeConverterTimeout(OfficeConverterError):
    code = "preview_timeout"
    default_message = "Chuyển tệp Word quá lâu. Hãy thử lại."


class OfficeConversionFailed(OfficeConverterError):
    code = "preview_failed"
    default_message = "Không chuyển được tệp Word."


class OfficeOutputInvalid(OfficeConversionFailed):
    code = "preview_invalid"
    default_message = "Bộ chuyển đổi trả về kết quả không hợp lệ."


def derived_root(storage_root: Path) -> Path:
    return storage_root / DERIVED_DIRNAME


def is_sha256(value: str) -> bool:
    return _SHA256.fullmatch(value) is not None


def source_digest(source_path: Path) -> str:
    """sha256 của tệp nguồn. Tệp lưu theo tên <sha256>.<kind> nên thường lấy ngay từ tên."""
    if is_sha256(source_path.stem):
        return source_path.stem
    digest = hashlib.sha256()
    with source_path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def find_soffice() -> Path | None:
    """LIBREOFFICE_PATH nếu có đặt (đặt mà sai thì coi như chưa cài), rồi PATH, rồi các chỗ cài mặc định."""
    configured = settings.libreoffice_path
    if configured:
        path = Path(configured)
        return path if path.is_file() else None
    for name in ("soffice", "libreoffice"):
        found = shutil.which(name)
        if found:
            return Path(found)
    candidates = list(_WINDOWS_PATHS if os.name == "nt" else _POSIX_PATHS)
    if os.name != "nt":
        # Bản cài từ trang LibreOffice nằm ở /opt/libreoffice<phiên bản>/.
        candidates += sorted((str(path) for path in Path("/opt").glob("libreoffice*/program/soffice")), reverse=True)
    for candidate in candidates:
        if Path(candidate).is_file():
            return Path(candidate)
    return None


@contextmanager
def exclusive_file_lock(path: Path, wait_seconds: float) -> Iterator[None]:
    """Khóa tệp giữa các tiến trình (và giữa các luồng, vì mỗi lần mở là một handle riêng).

    Cùng cách khóa với lock_source_storage, nhưng không chặn vô hạn: hết `wait_seconds` thì báo bận.
    """
    path.parent.mkdir(mode=0o750, parents=True, exist_ok=True)
    deadline = time.monotonic() + wait_seconds
    with path.open("a+b") as handle:
        while True:
            try:
                if os.name == "nt":
                    import msvcrt

                    handle.seek(0)
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except OSError:
                if time.monotonic() >= deadline:
                    raise OfficeConverterBusy() from None
                time.sleep(0.1)
        # Đóng descriptor giải phóng khóa trên cả hai nền tảng.
        yield


def run_soffice(args: Sequence[str], *, workdir: Path, lock_dir: Path, timeout: float) -> None:
    """Chạy `soffice <cờ không giao diện> <args>` trong `workdir`, chờ tới khi xong hoặc quá `timeout` giây.

    `lock_dir` chứa tệp khóa dùng chung của cả máy (thường là thư mục _derived).
    """
    soffice = find_soffice()
    if soffice is None:
        raise OfficeConverterUnavailable()
    if not _SOFFICE_SLOT.acquire(timeout=BUSY_WAIT_SECONDS):
        raise OfficeConverterBusy()
    try:
        with exclusive_file_lock(lock_dir / ".soffice.lock", BUSY_WAIT_SECONDS):
            # LibreOffice creates nested profile files. Keep its profile and temp paths short on Windows.
            with TemporaryDirectory(prefix="lms-office-") as temporary:
                _run(soffice, args, workdir, Path(temporary), timeout)
    finally:
        _SOFFICE_SLOT.release()


def _run(soffice: Path, args: Sequence[str], workdir: Path, scratch: Path, timeout: float) -> None:
    profile = scratch / "profile"
    temporary = scratch / "tmp"
    temporary.mkdir()
    command = [
        str(soffice),
        f"-env:UserInstallation={profile.resolve().as_uri()}",
        "--headless", "--invisible", "--norestore", "--nolockcheck", "--nodefault", "--nologo",
        "--nofirststartwizard",
        *args,
    ]
    env = {**os.environ, "TMPDIR": str(temporary), "TMP": str(temporary), "TEMP": str(temporary)}
    options: dict = {}
    if os.name == "nt":
        options["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    else:
        env["HOME"] = str(workdir)
        options["start_new_session"] = True
    try:
        process = subprocess.Popen(
            command, cwd=workdir, env=env,
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **options,
        )
    except OSError as exc:
        raise OfficeConverterUnavailable() from exc
    try:
        returncode = process.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        _kill_tree(process)
        raise OfficeConverterTimeout() from None
    except BaseException:
        _kill_tree(process)
        raise
    if returncode != 0:
        raise OfficeConversionFailed()


def _kill_tree(process: subprocess.Popen) -> None:
    if os.name == "nt":
        # soffice.exe chỉ là bộ khởi động; soffice.bin là tiến trình con, phải giết cả cây.
        subprocess.run(
            ["taskkill", "/PID", str(process.pid), "/T", "/F"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=15, check=False,
        )
    else:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    try:
        process.kill()
    except OSError:
        pass
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        pass
