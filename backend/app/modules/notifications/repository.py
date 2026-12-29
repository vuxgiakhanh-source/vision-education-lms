from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.models.notification import Notification, PushSubscription
from app.models.user import User
from sqlalchemy import (
    String,
    cast,
    delete,
    func,
    insert,
    literal,
    or_,
    select,
    true,
    update,
)
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

ADMIN_SECURITY = "admin_security"


class NotificationRepository:
    def __init__(self, db):
        self.db = db

    def admin_security_alert(self, now):
        # Only queue for enrolled devices. Details stay in the authenticated monitor.
        admins = self.db.scalars(select(User.id).join(
            PushSubscription, PushSubscription.user_id == User.id
        ).where(
            User.role == UserRole.ADMIN, User.is_active.is_(True), User.must_change_password.is_(False),
            PushSubscription.access_version == User.access_version,
        ).distinct())
        self._insert([{
            "user_id": uid, "topic": ADMIN_SECURITY, "created_at": now, "is_read": False,
            "event_key": f"admin-security:{now.isoformat()}", "title": "Vision Education · Bảo mật",
            "body": "Có hoạt động cần kiểm tra. Mở mục Bảo mật để xem chi tiết.",
            "href": "/admin/security",
        } for uid in admins], True)

    def staff(self):
        return dict(self.db.execute(select(User.id, User.role).where(
            User.role.in_(TEACHING_STAFF), User.is_active.is_(True),
        ).order_by(User.id)).all())

    def teacher_messages(self, messages, now):
        """Batch per scan. Keys are scoped to each teacher, just like student notices."""
        if not messages:
            return
        teachers = self.staff()
        pending = {}
        unkeyed = []
        for uid, topic, title, body, href, key in messages:
            if uid not in teachers:
                continue
            row = {"user_id": uid, "topic": topic, "title": title, "body": body[:512], "href": href,
                       "event_key": key, "created_at": now, "is_read": False}
            if key:
                pending[uid, key] = row
            else:
                unkeyed.append(row)
        if pending:
            existing = self.db.execute(select(Notification.user_id, Notification.event_key).where(
                Notification.event_key.in_({key for _, key in pending}),
                Notification.user_id.in_({uid for uid, _ in pending}),
            ))
            for uid, key in existing:
                pending.pop((uid, key), None)
        self._insert(unkeyed, False)
        self._insert(list(pending.values()), True)

    def sync_exam_groups(self, messages, teachers, now):
        """Called only with the complete exam scan, never a partial event feed."""
        n = Notification
        current = {(uid, *key.split(":")[:2]): key for uid, *_, key in messages
                   if key.startswith(("late:", "flagged:"))}
        previous = self.db.execute(select(n.id, n.user_id, n.event_key, n.body).where(
            n.user_id.in_(teachers), n.event_key.like("late:%") | n.event_key.like("flagged:%"),
        )).all()
        # Insert before retiring old ids. Stale read requests cannot mark a new revision.
        self.teacher_messages(messages, now)
        replaced = []
        for nid, uid, key, body in previous:
            kind, eid = key.split(":")[:2]
            version = current.get((uid, kind, eid))
            if version == key:
                continue
            if version:
                replaced.append(nid)
            elif kind == "late":
                self.db.execute(update(n).where(n.id == nid, n.event_key == key).values(
                    title="Đã xử lý bài nộp muộn", body=body.rsplit(" · ", 1)[0],
                    event_key=None, is_read=True))
            else:
                # Keep the history when the monitoring window closes.
                self.db.execute(update(n).where(n.id == nid, n.event_key == key).values(event_key=None))
            self.db.info.setdefault("bell_notices", set()).add(uid)
        if replaced:
            self.db.execute(delete(n).where(n.id.in_(replaced)))

    @staticmethod
    def _visible():
        # Historical notices must follow the same scope as their destination, before pagination.
        from app.core import clock
        from app.models.assistant_shift import AssistantShift
        from app.models.classroom import Class, ClassEnrollment
        from app.models.schedule import ClassSession
        from app.modules.classes.repository import assigned_students
        from app.modules.schedule.teacher.shift_transfers.repository import duty_owner

        n = Notification
        teacher = select(User.id).where(User.id == n.user_id, User.role == UserRole.TEACHER).correlate(n).exists()
        profile = literal("/teacher-students?q=HS") + cast(ClassEnrollment.student_id, String)
        student = assigned_students(n.user_id, clock.center_local_now()).where(
            or_(n.href == profile, n.href == profile + "&attention=1"),
        ).correlate(n).exists()
        link = literal("/teacher-schedule?session=") + cast(ClassSession.id, String) + "&"
        # session_id is the shift primary key. A missing row falls back to the class assignment.
        shift = (select(AssistantShift.assistant_id)
                 .where(AssistantShift.session_id == ClassSession.id)
                 .correlate(ClassSession).scalar_subquery())
        lesson = (select(ClassSession.id).join(Class, Class.id == ClassSession.class_id)
                  .where(duty_owner(shift) == n.user_id, n.href.startswith(link)).correlate(n).exists())
        # Security alerts belong to the admin monitor, never the teaching inbox or its badge.
        return (n.topic != ADMIN_SECURITY) & or_(n.href.is_(None), teacher,
                   (~n.href.startswith("/teacher-students?q=HS") & ~n.href.startswith("/teacher-schedule?session=")),
                   student, lesson)

    def history(self, uids, before, limit, unread_only=False):
        # Limit each user's index scan, even when other recipients have a long history.
        n = Notification
        page = select(n.user_id, n.id, n.topic, n.title, n.body, n.href, n.created_at, n.is_read).where(self._visible()).order_by(n.id.desc()).limit(limit)
        if unread_only:
            page = page.where(n.is_read.is_(False))
        if before is not None:
            page = page.where(n.id < before)
        if len(uids) == 1:
            return self.db.execute(page.where(n.user_id == next(iter(uids)))).all()
        if self.db.get_bind().dialect.name == "mysql":
            recent = page.where(n.user_id == User.id).correlate(User).lateral()
            query = (select(recent).select_from(User).join(recent, true())
                     .where(User.id.in_(uids)).order_by(recent.c.user_id, recent.c.id.desc()))
            return self.db.execute(query).all()
        # SQLite has no LATERAL.
        return [row for uid in uids for row in self.db.execute(page.where(n.user_id == uid))]

    def unread_counts(self, uids):
        n = Notification
        return dict(self.db.execute(select(n.user_id, func.count()).where(
            n.user_id.in_(uids), n.is_read.is_(False), self._visible(),
        ).group_by(n.user_id)).all())

    def mark_read(self, uid, ids):
        result = self.db.execute(update(Notification).where(
            Notification.user_id == uid, Notification.id.in_(ids), Notification.is_read.is_(False),
        ).values(is_read=True))
        return result.rowcount > 0

    def mark_all_read(self, uid, up_to):
        n = Notification
        ids = self.db.scalars(select(n.id).where(
            n.user_id == uid, n.id <= up_to, n.is_read.is_(False), self._visible(),
        )).all()
        return bool(ids) and self.mark_read(uid, ids)

    def student_messages(self, recipients, topic, title, body, href, now, key=None, *, grouped=None):
        """The caller owns the transaction. Retry-safe keys are scoped to a recipient."""
        ids = sorted(set(recipients))
        if not ids:
            return
        if key and not grouped:
            existing = self.db.scalars(select(Notification.user_id).where(Notification.event_key == key))
            ids = sorted(set(ids).difference(existing))
            if not ids:
                return
        recipients_query = select(User.id).where(
            User.id.in_(ids), User.is_active.is_(True), User.role == UserRole.STUDENT,
        ).order_by(User.id)
        # Concurrent uploads may both see an empty group. Lock the actual recipients
        # in order before looking up the group, not two overlapping empty key ranges.
        users = self.db.scalars(recipients_query.with_for_update() if grouped else recipients_query)
        rows = [{"user_id": uid, "topic": topic, "title": title, "body": body[:512], "href": href,
                     "event_key": key, "created_at": now, "is_read": False} for uid in users]
        # Replace a grouped upload atomically, keeping the id cursor chronological.
        old = {}
        if grouped and rows:
            old = dict(self.db.execute(select(Notification.user_id, Notification.id).where(
                Notification.event_key == key, Notification.user_id.in_(ids),
            ).order_by(Notification.user_id).with_for_update()).all())
            if old:
                self.db.execute(update(Notification).where(Notification.id.in_(old.values())).values(event_key=None))
                for row in rows:
                    if row["user_id"] in old:
                        row["body"] = grouped
        self._insert(rows, bool(key))
        if old:
            self.db.execute(delete(Notification).where(Notification.id.in_(old.values())))

    def withdraw(self, rows):
        """Gỡ thông báo theo câu chọn (id, user_id). Đọc id trước để lệnh xóa chỉ khóa đúng các dòng đó."""
        found = self.db.execute(rows).all()
        if found:
            self.db.info.setdefault("bell_notices", set()).update(uid for _, uid in found)
            self.db.execute(delete(Notification).where(Notification.id.in_([i for i, _ in found])))

    def _insert(self, rows, keyed):
        if not rows:
            return
        self.db.info.setdefault("bell_notices", set()).update(row["user_id"] for row in rows)
        table = Notification.__table__
        if not keyed:
            self.db.execute(insert(table), rows)
            return
        if self.db.get_bind().dialect.name == "mysql":
            statement = mysql_insert(table).on_duplicate_key_update(id=table.c.id)
        else:
            statement = sqlite_insert(table).on_conflict_do_nothing(index_elements=["event_key", "user_id"])
        self.db.execute(statement, rows)
