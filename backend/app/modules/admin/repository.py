from datetime import timedelta

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.admin import Activity, AdminSettings, AuditEntry, PresenceWindow
from app.models.auth_session import RefreshToken
from app.models.classroom import Class
from app.models.schedule import ClassSession as Lesson
from app.models.payroll import AssistantLock
from app.models.user import User
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository, duty_owner
from app.modules.students.teacher.directory import directory_rows


class AdminRepository:
    def __init__(self, db: Session):
        self.db = db

    def settings(self, lock=False):
        return self.db.get(AdminSettings, 1, with_for_update=lock or None, populate_existing=True)

    def user(self, uid):
        return self.db.get(User, uid, with_for_update=True, populate_existing=True)

    def assistant_duties(self, uid, now):
        """Việc còn giao cho trợ giảng: lớp còn mở đang phụ trách và số buổi sắp tới đang giữ."""
        classes = self.db.execute(select(Class.id, Class.name).where(
            Class.assistant_id == uid, or_(Class.ends_at.is_(None), Class.ends_at > now)).order_by(Class.name)).all()
        upcoming = ShiftRepository(self.db).sessions(duty_owner() == uid, Lesson.starts_at > now)
        return [dict(id=c.id, name=c.name) for c in classes], len(upcoming)

    def track_assistant_lock(self, uid, active, now):
        if active:
            for interval in self.db.scalars(select(AssistantLock).where(
                AssistantLock.assistant_id == uid, AssistantLock.until.is_(None)
            ).with_for_update()):
                interval.until = now
        else:
            self.db.add(AssistantLock(assistant_id=uid, since=now))

    def sessions(self, now, uid=None):
        q = (select(RefreshToken.id, RefreshToken.user_id, RefreshToken.created_at, RefreshToken.expires_at)
             .join(User, User.id == RefreshToken.user_id)
             .where(RefreshToken.revoked_at.is_(None), RefreshToken.expires_at > now,
                    RefreshToken.access_version == User.access_version, User.is_active.is_(True)))
        if uid is not None:
            q = q.where(RefreshToken.user_id == uid)
        return self.db.execute(q.order_by(RefreshToken.id.desc()))

    def directory(self, now):
        return {x["id"]: x for x in directory_rows(self.db, now)}

    def last_logins(self):
        return dict(self.db.execute(select(AuditEntry.actor, func.max(AuditEntry.at))
                    .where(AuditEntry.action == "Đăng nhập", AuditEntry.status == 200)
                    .group_by(AuditEntry.actor)).all())

    def pulse(self, uid, body, now, agent="", ip=None):
        self.pulses([(uid, body, now, agent, ip)])

    def pulses(self, items):
        ids = sorted({item[0] for item in items})
        # Lock accounts before the first consistent read, always in primary key order.
        self.db.scalars(select(User.id).where(User.id.in_(ids)).order_by(User.id).with_for_update()).all()
        latest = select(func.max(PresenceWindow.id)).where(PresenceWindow.uid.in_(ids)).group_by(PresenceWindow.uid)
        windows = {w.uid: w for w in self.db.scalars(select(PresenceWindow).where(PresenceWindow.id.in_(latest)))}
        days = {item[2].date() for item in items}
        daily = {(r.day, r.uid): r for r in self.db.scalars(
            select(Activity).where(Activity.day.in_(days), Activity.uid.in_(ids)))}
        for uid, body, now, agent, ip in items:
            self._pulse(uid, body, now, agent, ip, windows, daily)

    def _pulse(self, uid, body, now, agent, ip, windows, daily):
        window = windows.get(uid)
        if not window or now - window.seen > timedelta(seconds=60):
            window = PresenceWindow(uid=uid, started=now, seen=now)
            windows[uid] = window
            self.db.add(window)
        if now >= window.seen:
            ua = agent.lower()
            tablet = "ipad" in ua or ("android" in ua and "mobile" not in ua)
            mobile = "mobile" in ua or "iphone" in ua
            window.device = ("tablet" if tablet else "phone" if mobile else "desktop" if any(
                os in ua for os in ("windows", "macintosh", "linux")) else "unknown")
            window.browser = next((name for key, name in (
                ("edg", "Edge"), ("chrome", "Chrome"), ("crios", "Chrome"), ("firefox", "Firefox"),
                ("fxios", "Firefox"), ("safari", "Safari")) if key in ua), "")
            window.ip, window.seen = ip, now
        key = (now.date(), uid)
        # The user lock above serializes all writers for this uid before the
        # first consistent read. FOR UPDATE on a missing daily row instead
        # locks the same InnoDB gap for unrelated users and deadlocks inserts.
        row = daily.get(key)
        if not row:
            row = Activity(day=key[0], uid=uid, seen=now, views=0, materials=0)
            daily[key] = row
            self.db.add(row)
        if now >= row.seen:
            row.area, row.seen = body.area, now
        if body.view:
            row.views += 1
            row.materials += int(body.area == "materials")
