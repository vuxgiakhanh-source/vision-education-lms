"""Run as the rootless Podman owner in ~/vision-lms-live, alongside release_retention.py."""
import json
import os
import re
import shutil
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from subprocess import SubprocessError, check_output, run

if __package__:
    from .release_retention import ROLES, inventory, revision, snapshot
else:
    from release_retention import ROLES, inventory, revision, snapshot


def daily_archives(blocks=Path("backups/daily/blocks")):
    # Read authenticated manifests through the backup tool. Never publish paths or block IDs.
    try:
        catalog = json.loads(check_output(
            [sys.executable, "-B", "ops/daily/vps_daily.py", "list"], timeout=30))
        sizes = {}

        def size(entry):
            total = 0
            for key in entry["blocks"]:
                if not re.fullmatch("[a-f0-9]{64}", key):
                    return None
                if key not in sizes:
                    path = blocks / (key + ".bin")
                    sizes[key] = path.stat().st_size if path.is_file() else 0
                if not sizes[key]:
                    return None
                total += sizes[key]
            return total

        result = []
        for data in catalog:
            database = size(data["db"])
            files = [size(entry) for entry in data["files"].values()]
            complete = bool(database) and None not in files
            result.append(dict(at=datetime.fromisoformat(data["captured"]).timestamp(),
                               database=database or 0, files=sum(n or 0 for n in files), complete=complete))
        return sorted(result, key=lambda item: item["at"], reverse=True)
    except (OSError, SubprocessError, ValueError, KeyError, TypeError, AttributeError):
        return None


def archives():
    folder = Path("backups")
    db_ext, files_ext = ".sql.gz", ".files.tar.gz"
    bases = {p.name[:-len(ext)] for ext in (db_ext, files_ext) for p in folder.glob("*" + ext)}
    result = []
    for base in bases:
        db, files = [folder / (base + ext) for ext in (db_ext, files_ext)]
        sizes = [p.stat().st_size if p.is_file() else 0 for p in (db, files)]
        result.append(dict(at=max(p.stat().st_mtime for p in (db, files) if p.is_file()),
                           database=sizes[0], files=sizes[1]))
    return sorted(result, key=lambda item: item["at"], reverse=True)[:100]


def cleanup(now):
    records = []
    removed = 0
    delta = None
    path = Path("logs/retention.log")
    if path.exists():
        for line in path.read_text().splitlines():
            if " keep " in line:
                removed, delta = 0, None
            elif " removed " in line or " untagged " in line:
                removed += 1
            elif " disk_delta " in line:
                delta = int(line.split()[-1])
            elif line.endswith(" complete"):
                records.append(dict(at=datetime.fromisoformat(line.split()[0]).timestamp(),
                                    removed=removed, delta=delta))
    recent = [r["delta"] for r in records if r["at"] >= now.timestamp() - 30 * 86400]
    return dict(log=records[-30:][::-1], delta=sum(recent) if recent and None not in recent else None,
                enabled=run(["systemctl", "--user", "is-active", "--quiet", "vision-retention.timer"],
                            timeout=10).returncode == 0)


def disk_groups():
    # du counts allocated blocks and de-duplicates hard links across all arguments.
    def command(*args):
        return check_output(args, text=True, timeout=90).strip()

    graph = Path(command("podman", "info", "--format", "{{.Store.GraphRoot}}"))
    paths = {}
    for role, key, dest in (("db", "mysql", "/var/lib/mysql"), ("api", "uploads", "/data/exam-sources")):
        mounts = json.loads(command("podman", "inspect", "vlms-live-" + role, "--format", "{{json .Mounts}}"))
        name = next(m["Name"] for m in mounts if m["Destination"] == dest)
        paths[key] = graph / "volumes" / name
    paths.update(podman=graph, backups=Path("backups"), logs=Path("logs"), releases=Path("releases"))
    if any(p.stat().st_dev != Path.cwd().stat().st_dev for p in paths.values()):
        return None
    rows = command("podman", "unshare", "du", "-x", "-B1", "-d2", str(graph), "backups", "logs", "releases")
    sizes = {Path(path): int(size) for size, path in (line.split("\t", 1) for line in rows.splitlines())}
    result = {key: sizes[path] for key, path in paths.items()}
    result["volumes"] = sizes[graph / "volumes"] - result["mysql"] - result["uploads"]
    result["podman"] -= sizes[graph / "volumes"]
    # Only count readable blocks on this filesystem. Never request elevated privileges.
    system_paths = [p for p in (Path("/usr"), Path("/opt"), Path("/var/cache"), Path("/var/log"))
                    if p.is_dir() and p.stat().st_dev == Path.cwd().stat().st_dev]
    result["software"] = result["cache"] = 0
    if system_paths:
        scan = run(["du", "-x", "-B1", "-s", *system_paths], text=True, capture_output=True, timeout=45)
        for line in scan.stdout.splitlines():
            size, path = line.split("\t", 1)
            key = {"/var/cache": "cache", "/var/log": "logs"}.get(path, "software")
            result[key] += int(size)
    return result


def generate(folder):
    now = datetime.now(timezone.utc)
    inv = inventory()
    current = snapshot(inv)
    versions = json.loads(Path("ops/versions.json").read_text())
    if versions[-1] != current:
        raise RuntimeError("Pending release")
    available = {value[0] for value in inv.values()}
    releases = [dict(version=revision(v), present=all(v[k]["id"] in available for k in ROLES),
                     **{k: v[k]["rev"] for k in ROLES}) for v in versions[::-1][:4]]
    folder.mkdir(exist_ok=True)
    target = folder / "report.json"
    cutoff = (now - timedelta(days=90)).date().isoformat()
    history = json.loads(target.read_text())["history"] if target.exists() else {}
    history[now.date().isoformat()] = shutil.disk_usage(".").used
    try:
        groups = disk_groups()
    except (OSError, StopIteration, KeyError, ValueError, SubprocessError):
        groups = None
    report = dict(groups=groups, at=now.timestamp(), versions=releases, backups=archives(),
                  daily=daily_archives(), cleanup=cleanup(now),
                  history={k: v for k, v in history.items() if k > cutoff})
    temp = target.with_suffix(".tmp")
    temp.write_text(json.dumps(report))
    temp.chmod(0o644)
    os.replace(temp, target)


if __name__ == "__main__":
    generate(Path("ops/report"))
