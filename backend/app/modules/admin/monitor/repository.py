import math
import shutil
import time
from collections import Counter, defaultdict
from datetime import timedelta
from pathlib import Path

from app.core.changes import publish
from app.core.clock import center_local_now, to_center_iso
from app.core.config import settings
from app.core.system_settings import options
from app.models.admin import Activity, AuditEntry, MetricSample, PresenceWindow
from app.models.exam_attempt import ExamAttempt
from app.models.exam_source import ExamSourceFile
from app.models.material import GradeMaterial
from app.models.practice import PracticeAttempt
from app.modules.notifications.repository import NotificationRepository
from sqlalchemy import delete, func, select, text


def percentile(histogram):
    remaining = math.ceil(sum(histogram.values()) * .95)
    for ms in sorted(histogram):
        remaining -= histogram[ms]
        if remaining <= 0:
            return ms
    return None


def summarize(rows):
    histogram = Counter()
    streams, errors, requests = {}, 0, 0
    span = defaultdict(float)
    for row in rows:
        data = row.data
        histogram.update({int(k): v for k, v in data["latency"].items()})
        span[row.source] += data["seconds"]
        errors += data["errors"]
        streams[row.source] = data["streams"]
    requests = sum(histogram.values())
    return {"latency": percentile(histogram), "requests": round(requests / max(1, max(span.values())), 2) if span else None,
                "streams": sum(streams.values()) if streams else None, "workers": len(streams),
                "errors": round(100 * errors / requests, 2) if requests else None}


def host():
    path = settings.exam_source_storage_root
    disk = shutil.disk_usage(path if path.exists() else Path.cwd())
    data = {"disk": round(disk.used * 100 / disk.total, 1), "used": disk.used, "capacity": disk.total,
                "memory": None, "cpu": None}
    try:
        mem = {line.split(":")[0]: int(line.split()[1]) for line in Path("/proc/meminfo").read_text().splitlines()}
        if mem["MemTotal"] > 0 and 0 <= mem["MemAvailable"] <= mem["MemTotal"]:
            data["memory_total"] = mem["MemTotal"] * 1024
            data["memory_used"] = (mem["MemTotal"] - mem["MemAvailable"]) * 1024
            data["memory"] = round(100 * data["memory_used"] / data["memory_total"], 1)
    except (OSError, ValueError, IndexError, KeyError):
        pass
    try:
        lines = Path("/proc/stat").read_text().splitlines()
        data["vcpus"] = sum(line.startswith("cpu") and line[3:4].isdigit() for line in lines) or None
        cpu = list(map(int, lines[0].split()[1:9]))
        data["ticks"] = [sum(cpu), cpu[3] + cpu[4]]
    except (OSError, ValueError, IndexError, KeyError):
        pass
    return data


def measure_cpu(data, old):
    if old.get("ticks") and data.get("ticks"):
        total, idle = (a - b for a, b in zip(data["ticks"], old["ticks"]))
        if total > 0:
            data["cpu"] = round(100 * (1 - idle / total), 1)


def live_sample(previous):
    from app.core.admin_metrics import worker_windows

    data = host()
    measure_cpu(data, previous)
    data.update(summarize(worker_windows()))
    data["at"] = to_center_iso(center_local_now())
    return data


def recent_workers(db, now):
    return db.scalars(select(MetricSample).where(
        MetricSample.source.like("api-%"), MetricSample.at >= now - timedelta(seconds=65)
    ).order_by(MetricSample.at)).all()


def latest(db):
    return db.scalar(select(MetricSample).where(MetricSample.source == "system")
                     .order_by(MetricSample.at.desc()).limit(1))


def security_events(db, now):
    # Count recorded password failures, not requests blocked during cooldown.
    # Unknown accounts share the generic /login target and must not be grouped.
    targets = db.scalars(
        select(AuditEntry.target).where(
            AuditEntry.at > now - timedelta(minutes=10),
            AuditEntry.at <= now,
            AuditEntry.area == "Tài khoản",
            AuditEntry.action == "Đăng nhập",
            AuditEntry.status == 401,
            AuditEntry.target.startswith("Tài khoản #"),
        ).group_by(AuditEntry.target).having(func.count() >= 10).order_by(AuditEntry.target)
    )
    events = [{"key": f"login:{target}", "kind": "login", "target": target,
                   "message": f"{target} có ít nhất 10 lần sai mật khẩu trong 10 phút."}
              for target in targets]
    denied = db.scalars(select(AuditEntry.actor).where(
        AuditEntry.at > now - timedelta(minutes=5), AuditEntry.at <= now,
        AuditEntry.status == 403, AuditEntry.actor.is_not(None),
    ).group_by(AuditEntry.actor).having(func.count() >= 5).order_by(AuditEntry.actor))
    events.extend({"key": f"denied:{uid}", "kind": "denied", "actor": uid,
                       "message": f"Tài khoản #{uid} bị từ chối ít nhất 5 thao tác trong 5 phút."}
                  for uid in denied)
    changes = db.execute(select(AuditEntry.id, AuditEntry.actor, AuditEntry.changes).where(
        AuditEntry.at > now - timedelta(minutes=10), AuditEntry.at <= now,
        AuditEntry.area == "Cấu hình", AuditEntry.action == "Cập nhật cấu hình",
        AuditEntry.status.between(200, 299),
    ).order_by(AuditEntry.id.desc()))
    for entry in changes:
        groups = [name for field, name in (("teacher_rights", "giáo viên"), ("assistant_rights", "trợ giảng"))
                  if field in entry.changes]
        if groups:
            events.append({"key": f"rights:{entry.id}", "kind": "rights", "actor": entry.actor,
                               "message": f"Đã thay đổi quyền của {' và '.join(groups)}. Kiểm tra nhật ký #{entry.id}."})
    return events


def sample_system(factory, success):
    now = center_local_now().replace(microsecond=0)
    data = host()
    with factory.begin() as db:
        previous = latest(db)
        if previous and (now - previous.at).total_seconds() < 25:
            return
        old = previous.data if previous else {}
        measure_cpu(data, old)
        data.update(summarize(recent_workers(db, now)))
        data["sweeper"] = success
        config = options(db)
        events = security_events(db, now)
        active = {item["key"]: item["at"] for item in old.get("security", [])}
        for event in events:
            event["at"] = active.get(event["key"], to_center_iso(now))
        # Queue once per sample, with a separate lifetime for each account and rule.
        if any(event["key"] not in active for event in events):
            NotificationRepository(db).admin_security_alert(now)
        data["security"] = events
        alerts = [event["message"] for event in events]
        for key, label in (("cpu", "CPU"), ("memory", "RAM"), ("disk", "Ổ đĩa"),
                           ("latency", "P95 API"), ("errors", "Tỷ lệ lỗi 5xx")):
            value = data[key]
            if value is not None and value >= getattr(config, key):
                alerts.append(f"{label} đạt {value}" + (" ms" if key == "latency" else "%"))
        if not success:
            alerts.append("Một tác vụ tự động vừa thất bại")
        data["alerts"] = alerts
        db.add(MetricSample(at=now, source="system", data=data))
        if not previous or previous.at.date() != now.date():
            # Preserve the all-time record even after detailed samples expire.
            record = db.scalar(select(MetricSample).order_by(MetricSample.online.desc()).limit(1))
            if record:
                db.execute(delete(MetricSample).where(MetricSample.at < now - timedelta(days=32),
                                                       MetricSample.at != record.at))
            db.execute(delete(PresenceWindow).where(PresenceWindow.seen < now - timedelta(days=1)))
            db.execute(delete(Activity).where(Activity.day < now.date() - timedelta(days=62)))
    publish(("admin_operations",))


def warnings(db, config, now):
    sample = latest(db)
    if not sample:
        return []
    entries = [{"at": to_center_iso(sample.at), "message": m} for m in sample.data["alerts"]]
    if (now - sample.at).total_seconds() > config.sweeper:
        entries.append({"at": to_center_iso(sample.at), "message": "Mất tín hiệu từ Sweeper"})
    return entries


def monitor(db, config, minutes):
    now = center_local_now()
    start = now - timedelta(minutes=minutes)
    rows = db.scalars(select(MetricSample).where(MetricSample.source == "system",
                      MetricSample.at >= start).order_by(MetricSample.at)).all()
    interval = max(1, math.ceil(len(rows) / 90))
    samples = [dict(at=to_center_iso(r.at), **r.data) for r in reversed(rows[::-interval])]
    current = latest(db)
    data = dict(current.data if current else host())
    data.update(summarize(recent_workers(db, now)))
    data["at"] = to_center_iso(current.at) if current else None
    data["sweeperAt"] = data["at"]
    data["sweeper"] = bool(current and data["sweeper"] and (now - current.at).total_seconds() <= config.sweeper)
    before = time.perf_counter()
    db.execute(text("SELECT 1"))
    data["db_ms"] = round((time.perf_counter() - before) * 1000, 2)
    if db.get_bind().dialect.name == "mysql":
        data["connections"] = int(db.execute(text("SHOW GLOBAL STATUS LIKE 'Threads_connected'")).one()[1])
        data["limit"] = db.scalar(text("SELECT @@max_connections"))
    data["storage"] = [db.scalar(select(func.sum(m.size_bytes))) or 0 for m in (GradeMaterial, ExamSourceFile)]
    data["overdue"] = sum(db.scalar(select(func.count()).select_from(m).where(
        m.status == "in_progress", m.deadline_at < now - timedelta(minutes=1))) for m in (ExamAttempt, PracticeAttempt))
    alerts = warnings(db, config, now)
    history = []
    security_history = {}
    last = set()
    for row in rows:
        for event in row.data.get("security", []):
            if event["at"] == to_center_iso(row.at):
                security_history[event["key"], event["at"]] = event
        for message in set(row.data["alerts"]) - last:
            history.append({"at": to_center_iso(row.at), "message": message})
        last = set(row.data["alerts"])
    return {"data": data, "samples": samples, "alerts": alerts, "history": history[-50:][::-1],
                "security_history": list(security_history.values())[-50:][::-1],
                "security_stale": not current or (now - current.at).total_seconds() > config.sweeper}
