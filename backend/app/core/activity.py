from datetime import timedelta

from sqlalchemy import select

from app.core.clock import center_local_now
from app.core.logger import trace_id
from app.models.admin import Activity, AuditEntry
from app.models.user import User


def record(db, actor, role, area, action, target, status, ip, changes=None):
    if trace_id.get():
        changes = {**(changes or {}), "_trace": [None, trace_id.get()]}
    topics = db.info.setdefault("admin_journal", {"admin_journal"})
    if actor and role in ("teacher", "teaching_assistant") and area not in ("Tài chính", "Cấu hình", "Quản trị"):
        topics.add(f"journal-{actor}")
    db.add(AuditEntry(at=center_local_now(), actor=actor, role=role, area=area, action=action,
                      target=target, status=status, ip=ip, changes=changes or {}))


def online(db, now):
    # Across midnight a user may have two rows. Keep the most recent.
    return {uid: area for uid, area in db.execute(
        select(Activity.uid, Activity.area).join(User, User.id == Activity.uid)
        .where(User.is_active.is_(True), Activity.seen >= now - timedelta(seconds=60))
        .order_by(Activity.seen))}
