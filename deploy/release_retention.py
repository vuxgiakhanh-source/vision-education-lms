"""Run in ~/vision-lms-live as the rootless Podman owner. Preview by default."""
import argparse
import json
import os
import re
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

STATE = Path("ops/versions.json")
ROLES = ("web", "api", "sweeper")
PREFIX = "vlms-live-"


def run(*args):
    return subprocess.check_output(args, text=True, timeout=30).strip()


def require(ok):
    if not ok:
        raise RuntimeError("Release inventory mismatch. Cleanup suspended.")


def inventory():
    rows = run("podman", "ps", "-a", "--no-trunc", "--format",
               "{{.Names}}|{{.ID}}|{{.Image}}|{{.State}}|{{.ImageID}}")
    # Pod infra containers can have empty image name and ID. Keep them in mount checks.
    return {name: (cid, tag, state, image) for name, cid, tag, state, image
            in (line.split("|") for line in rows.splitlines())}


def component(inv, role, suffix=""):
    cid, tag, state, image = inv[PREFIX + role + suffix]
    kind = "web" if role == "web" else "api"
    match = re.fullmatch("localhost/vlms-live-" + kind + r":rt([1-9]\d*)", tag)
    require(match and state == ("exited" if suffix else "running"))
    require(all(re.fullmatch("[0-9a-f]{64}", x) for x in (cid, image)))
    return dict(id=cid, tag=tag, image=image, rev=int(match[1]))


def snapshot(inv):
    for name in ("db", "nginx"):
        require(inv[PREFIX + name][2] == "running")
    return {role: component(inv, role) for role in ROLES}


def seed(inv):
    # One-time inventory verified on rt52. Numbers identify the replacing deploy.
    history = []
    for rev, ends in [(49, (50, 50, 50)), (50, (51, 52, None)),
                      (51, (52, 52, None)), (52, (None, None, None))]:
        parts = {role: component(inv, role, f"-pre-rt{end}" if end else "")
                 for role, end in zip(ROLES, ends)}
        require([p["rev"] for p in parts.values()] == [rev, 50 if rev == 51 else rev, min(50, rev)])
        history.append(parts)
    return history


def revision(parts):
    return max(p["rev"] for p in parts.values())


def plan(history, inv):
    require(len(history) >= 4 and history[-1] == snapshot(inv))
    revisions = [revision(parts) for parts in history]
    require(revisions == sorted(set(revisions)))
    kept = [p for parts in history[-4:] for p in parts.values()]
    remove, tags = set(), {}
    for i, parts in enumerate(history):
        for role in ROLES:
            p = parts[role]
            if i + 1 == len(history) or history[i + 1][role] == p:
                continue
            suffix = f"-pre-rt{revisions[i+1]}"
            if p not in kept and PREFIX + role + suffix not in inv:
                require(all(row[0] != p["id"] for row in inv.values()))
            else:
                require(component(inv, role, suffix) == p)
                if p not in kept:
                    remove.add(p["id"])
            if p not in kept and all(k["tag"] != p["tag"] and k["image"] != p["image"] for k in kept):
                kind = "web" if role == "web" else "api"
                require(p["tag"] == f"localhost/vlms-live-{kind}:rt{int(p['rev'])}")
                tags[p["tag"]] = p["image"]
    require(all(row[0] in remove or row[1] not in tags for row in inv.values()))
    return sorted(remove), tags


def healthy():
    url = "https://visionedu.duckdns.org"
    build = run("podman", "exec", PREFIX + "web", "cat", "/app/.next/BUILD_ID")
    require(build and build in run("curl", "-fsS", "--max-time", "10", url + "/login"))
    require(json.loads(run("curl", "-fsS", "--max-time", "8", url + "/api/health/ready"))["status"] == "ready")
    require(run("curl", "-sS", "--max-time", "8", "-o", "/dev/null", "-w", "%{http_code}",
                url + "/api/admin/monitor/stream") == "401")


def expired_builds(history, inv, root=Path("releases")):
    protected = {p["rev"] for h in history[-4:] for p in h.values()}
    expired = {p["rev"] for h in history[:-4] for p in h.values()} - protected
    if not expired:
        return []
    require(root.is_dir() and not root.is_symlink() and shutil.rmtree.avoids_symlink_attacks)
    sources = run("podman", "inspect", "--format", "{{range .Mounts}}{{println .Source}}{{end}}",
                  *(row[0] for row in inv.values()))
    mounts = [Path(s).resolve() for s in sources.splitlines() if s.strip()]
    paths = []
    for number in sorted(expired):
        name = f"rt{int(number)}"
        folder = root / name
        require(not folder.is_symlink())
        targets = [folder / part for part in ("backend", "frontend", name + ".tar.gz")]
        targets.extend(root / (name + ext) for ext in (".tgz", "-api.tgz", "-web.tgz", "-update.tgz"))
        for target in targets:
            require(not target.is_symlink())
            if not target.exists():
                continue
            require(target.is_dir() if target.name in ("backend", "frontend") else target.is_file())
            full = target.resolve()
            require(all(m != full and m not in full.parents and full not in m.parents for m in mounts))
            require(not os.path.ismount(full))
            paths.append(target)
    return paths


def busy():
    query = ("SELECT (SELECT COUNT(*) FROM exam_attempts WHERE status='in_progress')"
             "+(SELECT COUNT(*) FROM practice_attempts WHERE status='in_progress')")
    return run("podman", "exec", PREFIX + "db", "sh", "-ec",
               'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" -N vision_lms -e "$1"', "sh", query) != "0"


def save(history):
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(history, indent=2))
    os.replace(tmp, STATE)


def log(*values):
    print(datetime.now(timezone.utc).isoformat(), *values, flush=True)


def check(apply, bootstrap):
    inv = inventory()
    live = snapshot(inv)
    if bootstrap:
        require(not STATE.exists())
        history = seed(inv)
    else:
        history = json.loads(STATE.read_text())
        if history[-1] == live and len(history) == 4 and apply:
            return
        if history[-1] != live:
            rev = revision(live)
            require(rev > revision(history[-1]) and Path(f"releases/rt{rev}").is_dir())
            require(all(p == history[-1][role] or p["rev"] == rev for role, p in live.items()))
            history.append(live)
    ids, tags = plan(history, inv)
    healthy()
    for parts in history[-4:]:
        for p in parts.values():
            require(run("podman", "image", "inspect", p["tag"], "--format", "{{.Id}}") == p["image"])
    paths = expired_builds(history, inv)
    log("keep", [revision(h) for h in history[-4:]], "retire", ids, tags, paths, "apply", apply)
    if not apply:
        return
    require(inv == inventory())
    save(history)  # Recover after partial removal using the original IDs.
    if (ids or tags or paths) and busy():
        log("deferred due to active attempts")
        return
    before = shutil.disk_usage(".").used
    for cid in ids:
        run("podman", "rm", cid)
        log("removed", cid)
    for tag, image in tags.items():
        if subprocess.run(["podman", "image", "exists", tag]).returncode == 1:
            continue
        require(run("podman", "image", "inspect", tag, "--format", "{{.Id}}") == image)
        run("podman", "rmi", tag)
        log("untagged", tag)
    for path in paths:
        if path.is_dir():
            shutil.rmtree(path)
        else:
            path.unlink()
        log("removed build", path)
    save(history[-4:])
    log("disk_delta", before - shutil.disk_usage(".").used)
    log("complete")


if __name__ == "__main__":
    import fcntl

    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--bootstrap-rt52", action="store_true")
    args = parser.parse_args()
    with open("attendance-release.lock", "a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit(0)
        check(args.apply, args.bootstrap_rt52)
