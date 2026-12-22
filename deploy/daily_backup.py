"""Daily encrypted, deduplicated snapshots for the Windows backup machine."""
import argparse
import contextlib
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shlex
import subprocess
import tarfile
import tempfile
from datetime import datetime
import zlib

from cryptography.fernet import Fernet, InvalidToken

if __package__:
    from .backup_lms import LIST_FILES
else:
    from backup_lms import LIST_FILES

CHUNK = 4 * 1024 * 1024
KEEP = 7


def digest(data):
    return hashlib.sha256(data).hexdigest()


def atomic(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as f:
        temp = Path(f.name)
        f.write(data)
        f.flush()
        os.fsync(f.fileno())
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def reserved(name):
    # Enforce Windows restore rules even when verifying snapshots on Linux.
    if hasattr(os.path, "isreserved"):
        return os.path.isreserved(name)
    return (name.endswith((" ", ".")) or re.search(r'[\x00-\x1f*?"<>|]', name)
            or re.fullmatch(r"CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]",
                            name.split(".")[0].rstrip().upper()))


def check_path(name):
    if (not name or PurePosixPath(name).as_posix() != name or name.startswith("/")
            or "\\" in name or ":" in name or ".." in name.split("/") or name == "."
            or any(reserved(x) for x in name.split("/"))):
        raise ValueError("Unsafe storage path")


class Store:
    def __init__(self, root, cipher):
        self.root = root
        self.cipher = cipher
        self.checked = set()

    def blob(self, key):
        if not re.fullmatch("[a-f0-9]{64}", key):
            raise ValueError("Bad block id")
        return self.root / "blocks" / (key + ".bin")

    def read(self, key):
        data = zlib.decompress(self.cipher.decrypt(self.blob(key).read_bytes()))
        if digest(data) != key:
            raise ValueError("Block mismatch")
        self.checked.add(key)
        return data

    def valid(self, key):
        if key in self.checked:
            return True
        try:
            self.read(key)
        except (FileNotFoundError, InvalidToken, ValueError, zlib.error):
            return False
        return True

    def put(self, stream, sql=False):
        keys = []
        checksum = hashlib.sha256()
        while chunk := stream.read(CHUNK):
            if sql and not keys and b"CREATE TABLE " not in chunk:
                raise ValueError("Missing SQL tables")
            checksum.update(chunk)
            key = digest(chunk)
            if not self.valid(key):
                atomic(self.blob(key), self.cipher.encrypt(zlib.compress(chunk)))
                self.read(key)
            keys.append(key)
        if sql and not keys:
            raise ValueError("Empty database")
        return {"sha": checksum.hexdigest(), "blocks": keys}

    def snapshots(self):
        return sorted(p for p in self.root.glob("????-??-??.snapshot")
                      if re.fullmatch(r"\d{4}-\d{2}-\d{2}\.snapshot", p.name))

    def load(self, path):
        data = json.loads(self.cipher.decrypt(path.read_bytes()))
        if data["date"] + ".snapshot" != path.name or data["source"] != "vision_lms":
            raise ValueError("Unexpected snapshot")
        return data

    def publish(self, data):
        path = self.root / (data["date"] + ".snapshot")
        if not path.exists() or self.load(path) != data:
            atomic(path, self.cipher.encrypt(json.dumps(data).encode()))
        if self.load(path) != data:
            raise ValueError("Manifest read-back failed")

    def prune(self):
        paths = self.snapshots()
        if len(paths) <= KEEP:
            return
        keep = {k for p in paths[-KEEP:] for k in keys(self.load(p))}
        if not all(self.valid(k) for k in keep):
            raise ValueError("Retention stopped: damaged snapshot")
        for p in paths[:-KEEP]:
            old = self.load(p)
            p.unlink()
            for k in set(keys(old)) - keep:
                self.blob(k).unlink(missing_ok=True)

    def restore(self, data, output):
        output.mkdir(parents=True, exist_ok=False)
        for name, entry in [("database.sql", data["db"]), *(
                ("exam-sources/" + n, e) for n, e in data["files"].items())]:
            check_path(name)
            dest = output / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            checksum = hashlib.sha256()
            with dest.open("xb") as f:
                for key in entry["blocks"]:
                    chunk = self.read(key)
                    checksum.update(chunk)
                    f.write(chunk)
            if checksum.hexdigest() != entry["sha"]:
                raise ValueError("Restored file mismatch")


def keys(data):
    for entry in [data["db"], *data["files"].values()]:
        yield from entry["blocks"]


@contextlib.contextmanager
def remote(cfg, *cmd):
    ssh = [str(Path(os.environ["SystemRoot"]) / "System32/OpenSSH/ssh.exe"),
           "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=12",
           "-oServerAliveInterval=15", "-oServerAliveCountMax=3", "-i", cfg["identity"],
           "--", cfg["host"], shlex.join(cmd)]
    with subprocess.Popen(ssh, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          creationflags=subprocess.CREATE_NO_WINDOW) as proc:
        try:
            yield proc.stdout
            if proc.wait(timeout=30):
                raise RuntimeError("SSH export failed")
        finally:
            if proc.poll() is None:
                proc.kill()


def capture(cfg, store, previous, today):
    def storage(*args):
        return remote(cfg, "podman", "exec", "-w", "/data/exam-sources", "vlms-live-api", *args)

    def index():
        with storage("python", "-c", LIST_FILES) as f:
            return json.load(f)

    before = index()
    files = {}
    missing = []
    known = {entry["sha"]: entry for entry in previous.values()}
    for name, sha in before.items():
        check_path(name)
        entry = known.get(sha)
        if entry and all(store.valid(k) for k in entry["blocks"]):
            files[name] = entry
        else:
            missing.append(name)
    with remote(cfg, "podman", "exec", "vlms-live-db", "sh", "-ec",
                'test "$MYSQL_DATABASE" = vision_lms; '
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction '
                '--skip-dump-date --no-tablespaces --set-gtid-purged=OFF --hex-blob vision_lms') as f:
        db = store.put(f, sql=True)
    for i in range(0, len(missing), 80):
        batch = missing[i:i+80]
        with storage("tar", "--no-recursion", "-cf", "-", "--", *batch) as raw:
            with tarfile.open(fileobj=raw, mode="r|") as archive:
                for item in archive:
                    if not item.isfile() or item.name not in batch:
                        raise ValueError("Unexpected archive entry")
                    with archive.extractfile(item) as f:
                        files[item.name] = store.put(f)
            while raw.read(CHUNK):
                pass
    if {n: e["sha"] for n, e in files.items()} != before or index() != before:
        raise ValueError("Storage changed during capture")
    return {"source": "vision_lms", "date": today, "db": db, "files": files,
            "captured": datetime.now().astimezone().isoformat(timespec="seconds")}


def run(cfg, local, cloud, today):
    paths = local.snapshots()
    last = local.load(paths[-1]) if paths else None
    if not last or last["date"] != today:
        last = capture(cfg, local, last["files"] if last else {}, today)
        local.publish(last)
    for path in local.snapshots()[-KEEP:]:
        data = local.load(path)
        for k in set(keys(data)):
            if not local.valid(k):
                if cloud is None:
                    raise ValueError(f"Missing or corrupt local block in {path.name}")
                cloud.read(k)
                atomic(local.blob(k), cloud.blob(k).read_bytes())
                local.read(k)
            if cloud is not None and not cloud.valid(k):
                atomic(cloud.blob(k), local.blob(k).read_bytes())
                cloud.read(k)
        if cloud is not None:
            cloud.publish(data)
    if cloud is not None:
        cloud.prune()
    local.prune()
    return last


def main():
    import msvcrt
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=Path(__file__).with_name("settings.json"))
    parser.add_argument("--restore", type=Path, help="New directory for a verified plaintext export")
    parser.add_argument("--cloud", action="store_true")
    parser.add_argument("--date")
    args = parser.parse_args()
    base = args.config.parent
    cfg = json.loads(args.config.read_text(encoding="utf-8-sig"))
    cipher = Fernet(Path(cfg["key"]).read_bytes().strip())
    local = Store(Path(cfg["local"]), cipher)
    cloud = Store(Path(cfg["cloud"]), cipher) if cfg.get("cloud") else None
    if args.cloud and cloud is None:
        parser.error("Cloud storage is not configured")
    with (base / "run.lock").open("a+b") as lock:
        msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        if args.restore:
            store = cloud if args.cloud else local
            paths = store.snapshots()
            if args.date:
                paths = [p for p in paths if p.stem == args.date]
            if not paths:
                raise ValueError("No matching snapshot")
            store.restore(store.load(paths[-1]), args.restore)
            print("Verified restoration", paths[-1].name)
            return
        now = datetime.now()
        try:
            if not local.root.is_dir() or (cloud is not None and not cloud.root.parent.is_dir()):
                raise RuntimeError("Backup location unavailable")
            data = run(cfg, local, cloud, now.date().isoformat())
            destination = "local+OneDrive-folder" if cloud is not None else "local-only"
            result = f'OK captured={data["captured"]} files={len(data["files"])} {destination} verified'
        except Exception as exc:
            result = "FAILED " + type(exc).__name__ + " " + str(exc)[:160]
            raise
        finally:
            with (base / "backup.log").open("a", encoding="utf-8") as log:
                print(now.isoformat(timespec="seconds"), result, file=log)
        print(result)


if __name__ == "__main__":
    main()
