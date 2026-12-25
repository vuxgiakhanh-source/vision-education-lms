from hashlib import sha256

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.models.notification import Notification, PushSubscription
from app.models.user import User

from ..repository import NotificationRepository

MAX_DEVICES = 10


def endpoint_hash(endpoint):
    return sha256(endpoint.encode()).hexdigest()


class PushRepository:
    def __init__(self, db):
        self.db = db

    def save(self, uid, access_version, endpoint, p256dh, auth, now):
        """Một thiết bị một dòng: tài khoản khác đăng nhập trên cùng máy thì dòng chuyển sang tài khoản đó."""
        s = PushSubscription
        values = dict(user_id=uid, access_version=access_version, endpoint=endpoint, p256dh=p256dh, auth=auth,
                      updated_at=now)
        row = dict(values, endpoint_hash=endpoint_hash(endpoint))
        if self.db.get_bind().dialect.name == "mysql":
            statement = mysql_insert(s).values(row).on_duplicate_key_update(**values)
        else:
            statement = sqlite_insert(s).values(row).on_conflict_do_update(index_elements=["endpoint_hash"], set_=values)
        self.db.execute(statement)
        extra = self.db.scalars(select(s.id).where(s.user_id == uid)
                                .order_by(s.updated_at.desc(), s.id.desc()).offset(MAX_DEVICES).limit(100)).all()
        if extra:
            self.db.execute(delete(s).where(s.id.in_(extra)))

    def remove(self, uid, endpoint):
        s = PushSubscription
        self.db.execute(delete(s).where(s.endpoint_hash == endpoint_hash(endpoint), s.user_id == uid))

    def remove_expired(self, ids):
        self.db.execute(delete(PushSubscription).where(PushSubscription.id.in_(ids)))

    def claim(self, limit):
        """Nhận các thông báo chờ đẩy. Hai tiến trình chạy trùng không nhận cùng một dòng."""
        n = Notification
        waiting = self.db.scalars(select(n.id).where(n.push_pending.is_(True)).order_by(n.id).limit(limit)).all()
        if not waiting:
            return []
        # Khóa theo khóa chính và bỏ qua dòng đang bận, để không bao giờ chờ giao dịch nghiệp vụ.
        ids = self.db.scalars(select(n.id).where(n.id.in_(waiting), n.push_pending.is_(True))
                              .with_for_update(skip_locked=True)).all()
        if ids:
            self.db.execute(update(n).where(n.id.in_(ids)).values(push_pending=False))
        return ids

    def unread(self, ids, since):
        """Chỉ thông báo còn chưa đọc, còn trong phạm vi được xem và chưa quá cũ."""
        n = Notification
        return self.db.execute(select(n.id, n.user_id, n.topic, n.title, n.body, n.href).where(
            n.id.in_(ids), n.is_read.is_(False), n.created_at >= since, NotificationRepository._visible(),
        ).order_by(n.id)).all()

    def devices(self, uids):
        s = PushSubscription
        return self.db.execute(select(s.id, s.user_id, s.endpoint, s.p256dh, s.auth).join(User, User.id == s.user_id).where(
            s.user_id.in_(uids), User.is_active.is_(True), User.must_change_password.is_(False),
            User.access_version == s.access_version,
        ).order_by(s.id)).all()

    def unread_counts(self, uids):
        return NotificationRepository(self.db).unread_counts(uids)
