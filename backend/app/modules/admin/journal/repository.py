from datetime import timedelta

from app.core.clock import to_center_iso
from app.models.admin import AuditEntry as Entry
from app.models.user import User
from sqlalchemy import func, or_, select


def journal(service, start, end, role, area, action, result, query, page, size, actor, through=None):
    service.access("journal")
    db = service.db
    filters = [Entry.at >= start, Entry.at < end + timedelta(days=1)]
    if through is not None:  # Xuất tệp chốt ở dòng này để dòng mới ghi thêm không làm lệch trang.
        filters.append(Entry.id <= through)
    if actor is not None:
        filters.append(Entry.actor == actor)
    if not service.root:
        filters += [Entry.actor == service.identity.user_id,
                    Entry.area.notin_(["Tài chính", "Cấu hình", "Quản trị"])]
    for col, value in ((Entry.role, role), (Entry.area, area), (Entry.action, action)):
        if value:
            filters.append(col == value)
    if result == "ok":
        filters.append(Entry.status < 400)
    if result == "failed":
        filters.append(Entry.status >= 400)
    if action == "Đăng nhập" and query.startswith("Tài khoản #") and query.removeprefix("Tài khoản #").isdecimal():
        # A link from Security must not mix account #2 with #20 or #21.
        filters.append(Entry.target == query)
    elif query:
        columns = [User.full_name, Entry.target, Entry.action] + ([Entry.ip] if service.root else [])
        filters.append(or_(*(col.contains(query, autoescape=True) for col in columns)))
    base = select(Entry, User.full_name).outerjoin(User, User.id == Entry.actor).where(*filters)
    rows = db.execute(base.order_by(Entry.id.desc()).offset((page - 1) * size).limit(size))
    items = [{"id": r.id, "at": to_center_iso(r.at), "actor": r.actor, "name": name, "role": r.role, "action": r.action,
                  "area": r.area, "target": r.target, "status": r.status, "ip": r.ip if service.root else None,
                  "trace": r.changes.get("_trace", [None, None])[1],
                  "changes": {k: v for k, v in r.changes.items() if k != "_trace"} if service.root else {}}
             for r, name in rows]
    counts = dict(db.execute(base.with_only_columns(Entry.action, func.count()).group_by(Entry.action)).all())
    return {"items": items, "total": sum(counts.values()), "counts": counts}
