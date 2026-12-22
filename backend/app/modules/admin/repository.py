from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import center_local_now
from app.core.logger import trace_id
from app.models.admin import Activity, AdminSettings, AuditEntry
from app.models.auth_session import RefreshToken
from app.models.user import User
from app.modules.students.teacher.directory.repository import StudentDirectoryRepository
from .schemas import Options


def options(db):
    row = db.get(AdminSettings, 1)
    return Options.model_validate(row.data) if row else Options()


def record(db, actor, role, area, action, target, status, ip, changes=None):
    if trace_id.get():
        changes = {**(changes or {}), "_trace": [None, trace_id.get()]}
    db.add(AuditEntry(at=center_local_now(), actor=actor, role=role, area=area, action=action,
                      target=target, status=status, ip=ip, changes=changes or {}))


def online(db, now):
    # Across midnight a user may have two rows. Keep the most recent.
    return {uid: area for uid, area in db.execute(
        select(Activity.uid, Activity.area).join(User, User.id == Activity.uid)
        .where(User.is_active.is_(True), Activity.seen >= now - timedelta(seconds=60))
        .order_by(Activity.seen))}


class AdminRepository:
    def __init__(self, db: Session):
        self.db = db

    def settings(self, lock=False):
        return self.db.get(AdminSettings, 1, with_for_update=lock or None, populate_existing=True)

    def user(self, uid):
        return self.db.get(User, uid, with_for_update=True, populate_existing=True)

    def sessions(self, now, uid=None):
        q = (select(RefreshToken.id, RefreshToken.user_id, RefreshToken.created_at, RefreshToken.expires_at)
             .join(User, User.id == RefreshToken.user_id)
             .where(RefreshToken.revoked_at.is_(None), RefreshToken.expires_at > now,
                    RefreshToken.access_version == User.access_version, User.is_active.is_(True)))
        if uid is not None:
            q = q.where(RefreshToken.user_id == uid)
        return self.db.execute(q.order_by(RefreshToken.id.desc()))

    def directory(self, now):
        return {x["id"]: x for x in StudentDirectoryRepository(self.db).directory(now)}

    def last_logins(self):
        return dict(self.db.execute(select(AuditEntry.actor, func.max(AuditEntry.at))
                    .where(AuditEntry.action == "Đăng nhập", AuditEntry.status == 200)
                    .group_by(AuditEntry.actor)).all())

    def pulse(self, uid, body, now):
        # Serialize only concurrent tabs of this user.
        self.db.scalar(select(User.id).where(User.id == uid).with_for_update())
        key = (now.date(), uid)
        row = self.db.get(Activity, key, with_for_update=True)
        if not row:
            row = Activity(day=key[0], uid=uid, seen=now, views=0, materials=0)
            self.db.add(row)
        if now >= row.seen:
            row.area, row.seen = body.area, now
        if body.view:
            row.views += 1
            row.materials += int(body.area == "materials")
