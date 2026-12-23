"""Capture on the VPS and stream verified blocks to the Windows backup task."""
import contextlib
import json
import subprocess
import sys
from datetime import datetime
from pathlib import Path

from cryptography.fernet import Fernet

if __package__:
    from . import daily_backup as daily
else:
    import daily_backup as daily


@contextlib.contextmanager
def command(cfg, *args):
    with subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE) as proc:
        try:
            yield proc.stdout
            if proc.wait(timeout=30):
                raise RuntimeError("Podman backup command failed")
        finally:
            if proc.poll() is None:
                proc.kill()


def save_day(store, day):
    paths = store.snapshots()
    last = store.load(paths[-1]) if paths else None
    if last and last["date"] > day:
        raise ValueError("Clock earlier than latest backup")
    if not last or last["date"] != day:
        data = daily.capture({}, store, last["files"] if last else {}, day, command=command)
        data["captured"] = datetime.now(daily.VIETNAM).isoformat(timespec="seconds")
        daily.verify_snapshot(store, data)
        store.publish(data)
    for path in store.snapshots()[-daily.KEEP:]:
        daily.verify_snapshot(store, store.load(path))
    store.prune()


def export(store, action, ids, output):
    catalog = [store.load(p) for p in store.snapshots()[-daily.KEEP:]]
    if action == "list" and not ids:
        output.write(json.dumps(catalog).encode())
        return
    if action != "blocks" or not 1 <= len(ids) <= 64:
        raise ValueError("Invalid export")
    allowed = {k for data in catalog for k in daily.keys(data)}
    if not set(ids) <= allowed:
        raise ValueError("Requested block unavailable")
    for key in ids:
        chunk = store.read(key)
        output.write(len(chunk).to_bytes(4, "big"))
        output.write(chunk)


def main():
    import fcntl
    home = Path.home()
    root = home / "vision-lms-live"
    key = home / ".config/vision-lms/daily-vps.key"
    store = daily.Store(root / "backups/daily", Fernet(key.read_bytes().strip()))
    action, *ids = sys.argv[1:]
    with (store.root / "daily.lock").open("a+b") as lock:
        if action == "capture" and not ids:
            fcntl.flock(lock, fcntl.LOCK_EX)
            with (root / "attendance-release.lock").open("a+b") as release:
                fcntl.flock(release, fcntl.LOCK_SH)
                day = datetime.now(daily.VIETNAM).date().isoformat()
                save_day(store, day)
            print("Verified", day, "retained", len(store.snapshots()))
        else:
            fcntl.flock(lock, fcntl.LOCK_SH)
            export(store, action, ids, sys.stdout.buffer)


if __name__ == "__main__":
    main()
