from collections import defaultdict
from datetime import timedelta

from sqlalchemy import select

from app.core.clock import to_center_iso
from app.models.admin import PresenceWindow
from app.models.user import User

from ..overview.repository import active_areas


def snapshot(repo, now):
    db = repo.db
    areas = active_areas(db, now)
    start = now - timedelta(hours=1)
    ttl = timedelta(seconds=60)
    intervals = list(db.scalars(select(PresenceWindow).where(
        PresenceWindow.seen >= start - ttl).order_by(PresenceWindow.id)))
    latest = {}
    gaps = defaultdict(list)
    counts, arrivals, departures = [0] * 60, [0] * 12, [0] * 12
    for row in intervals:
        latest[row.uid] = row
        expiry = row.seen + ttl
        if start < row.started <= now:
            arrivals[min(11, (row.started - start) // timedelta(minutes=5))] += 1
        if start < expiry < now:
            departures[(expiry - start) // timedelta(minutes=5)] += 1
            gaps[row.uid].append(to_center_iso(expiry))
        for i in range(60):
            if row.started <= start + timedelta(minutes=i + 1) <= expiry:
                counts[i] += 1
    counts[-1] = len(areas)
    directory = repo.directory(now)
    sessions = defaultdict(int)
    for token in repo.sessions(now):
        sessions[token.user_id] += 1
    last = repo.last_logins()
    users = []
    for uid, name, role in db.execute(select(User.id, User.full_name, User.role)
                                      .where(User.id.in_(areas)).order_by(User.id)):
        w = latest.get(uid)
        if w and w.seen < now - ttl:
            w = None
        users.append(dict(id=uid, name=name, role=role.value, area=areas[uid],
                          classroom=directory.get(uid, {}).get("classroom"),
                          device=w.device if w else "unknown", browser=w.browser if w else "",
                          ip=w.ip if w else None, seen=to_center_iso(w.seen) if w else None,
                          seconds=int((now - w.started).total_seconds()) if w else None,
                          gaps=gaps[uid], sessions=sessions[uid],
                          login=to_center_iso(last[uid]) if uid in last else None))
    points = [[(start + timedelta(minutes=i + 1)).strftime("%H:%M"), n] for i, n in enumerate(counts)]
    return dict(at=to_center_iso(now), users=users, points=points, arrivals=arrivals, departures=departures)
