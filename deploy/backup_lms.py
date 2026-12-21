"""Pull a verified DB + exam file backup to a separate machine. No remote writes."""

import argparse
import hashlib
import io
import json
import os
import secrets
import shlex
import subprocess
import tarfile
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

from cryptography.fernet import Fernet


# Fernet authenticates whole messages in memory. Fail closed before exhausting RAM.
LIMIT = 128 * 1024 * 1024
LIST_FILES = """
import hashlib,json,pathlib
files = {}
for path in pathlib.Path('.').rglob('*'):
    if '.changes' in path.parts or path.name.endswith('.lock'):
        continue
    if path.is_symlink():
        raise ValueError('Link in exam storage')
    if path.is_file():
        with path.open('rb') as f:
            files[path.as_posix()] = hashlib.file_digest(f, 'sha256').hexdigest()
print(json.dumps(files))
"""


def hashes(archive):
    entries = {}
    with tarfile.open(fileobj=io.BytesIO(archive), mode="r:gz") as tar:
        for item in tar:
            path = PurePosixPath(item.name)
            if path.is_absolute() or ".." in path.parts or "\\" in item.name or ":" in item.name:
                raise ValueError("Unexpected archive path")
            if item.isdir():
                continue
            if not item.isfile() or path.as_posix() in entries:
                raise ValueError("Unexpected archive entry")
            with tar.extractfile(item) as stream:
                entries[path.as_posix()] = hashlib.file_digest(stream, "sha256").hexdigest()
    return entries


def manifest(sql, archive):
    return {"sql": hashlib.sha256(sql).hexdigest(), "tar": hashlib.sha256(archive).hexdigest(),
            "files": hashes(archive)}


def verify(payload, cipher):
    with zipfile.ZipFile(io.BytesIO(cipher.decrypt(payload))) as bundle:
        actual = manifest(bundle.read("database.sql"), bundle.read("exam-sources.tar.gz"))
        if actual != json.loads(bundle.read("manifest.json")):
            raise ValueError("Backup checksum mismatch")
        return actual


def backup(run, prefix, cipher, output):
    def storage(*args):
        return run("podman", "exec", "-w", "/data/exam-sources", prefix + "-api", *args)

    def dump():
        return run("podman", "exec", prefix + "-db", "sh", "-ec",
                   'MYSQL_PWD="${MYSQL_ROOT_PASSWORD:?}" exec mysqldump -uroot --single-transaction '
                   '--skip-dump-date --no-tablespaces --set-gtid-purged=OFF --hex-blob "${MYSQL_DATABASE:?}"')

    before = json.loads(storage("python", "-c", LIST_FILES))
    sql = dump()
    if b"CREATE TABLE `alembic_version`" not in sql:
        raise ValueError("LMS schema missing")
    archive = storage("tar", "--exclude=./.changes", "--exclude=*.lock", "-czf", "-", ".")
    if len(sql) + len(archive) > LIMIT:
        raise ValueError("Snapshot too large for this in-memory backup format")
    meta = manifest(sql, archive)
    if before != meta["files"] or dump() != sql or json.loads(storage("python", "-c", LIST_FILES)) != before:
        raise ValueError("Source changed during backup. Retry during a quiet period.")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bundle:
        bundle.writestr("database.sql", sql, compress_type=zipfile.ZIP_DEFLATED)
        bundle.writestr("exam-sources.tar.gz", archive)
        bundle.writestr("manifest.json", json.dumps(meta))
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    target = output / f"{prefix}-{stamp}-{secrets.token_hex(4)}.zip.fernet"
    with tempfile.TemporaryDirectory(dir=output) as stage:
        temp = Path(stage) / "pending"
        with temp.open("xb") as f:
            f.write(cipher.encrypt(buffer.getvalue()))
            f.flush()
            os.fsync(f.fileno())
        if verify(temp.read_bytes(), cipher) != meta:
            raise ValueError("Backup read-back failed")
        temp.rename(target)
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", required=True)
    parser.add_argument("--identity", type=Path, required=True)
    parser.add_argument("--key", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--prefix", choices=["rt27-test", "vlms-live"], required=True)
    args = parser.parse_args()
    if any(p.resolve().is_relative_to(args.output.resolve()) for p in (args.key, args.identity)):
        parser.error("Keep keys outside the backup directory")
    cipher = Fernet(args.key.read_bytes().strip())

    def run(*command):
        ssh = ["ssh", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes", "-oConnectTimeout=10",
               "-oServerAliveInterval=15", "-i", str(args.identity), "--", args.host, shlex.join(command)]
        with subprocess.Popen(ssh, stdout=subprocess.PIPE, stdin=subprocess.DEVNULL) as proc:
            try:
                data = proc.stdout.read(LIMIT + 1)
                if len(data) > LIMIT:
                    raise ValueError("Backup input exceeds size limit")
                if proc.wait(timeout=30):
                    raise RuntimeError("Remote backup command failed")
                return data
            finally:
                if proc.poll() is None:
                    proc.kill()

    print(backup(run, args.prefix, cipher, args.output))


if __name__ == "__main__":
    main()
