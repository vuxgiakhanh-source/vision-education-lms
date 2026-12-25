"""Đẩy thông báo trên chuông tới điện thoại. Tiến trình nền gọi, không gửi trong request của người dùng."""
import json
from base64 import urlsafe_b64encode
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from functools import lru_cache
from threading import local

import requests
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from py_vapid import Vapid
from pywebpush import WebPushException, webpush

from app.core.config import settings
from app.core.logger import logger

from ..service import shown_href, shown_topic

BATCH = 200
WORKERS = 8
MAX_AGE = timedelta(hours=1)  # Sweeper dừng lâu rồi chạy lại: không dội tin cũ, chuông vẫn còn đủ.
MAX_PER_USER = 5  # Nhiều tin cùng lúc chỉ hiện các tin mới nhất, số trên biểu tượng vẫn đếm đủ.
TTL = 24 * 3600
REMINDERS = {
    "score_reminder": ("Cô nhắc em ôn bài", "Cô nhắc em ôn lại bài sau 2 lần liên tiếp dưới 7 điểm.", "/student-practice"),
    "attendance_reminder": ("Cô nhắc em đi học đều", "Cô nhắc em đi học đều sau 2 buổi vắng liên tiếp.", "/student-schedule"),
}


@lru_cache(maxsize=1)
def _public_key(private_key):
    point = Vapid.from_string(private_key).public_key.public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    return urlsafe_b64encode(point).rstrip(b"=").decode()


def public_key():
    """Khóa công khai trình duyệt cần khi đăng ký. None: máy chủ chưa bật thông báo đẩy."""
    return _public_key(settings.web_push_private_key) if settings.web_push_private_key else None


def message(notice, unread):
    title, body, href = REMINDERS.get(shown_topic(notice.topic), ("Vision Education", "", "/"))
    return json.dumps({
        "id": notice.id, "title": notice.title or title, "body": notice.body or body,
        "href": shown_href(notice.topic, notice.href) or href, "unread": unread,
    }, ensure_ascii=False)


_thread = local()


def send(device, data):
    """Trả False khi thiết bị đã gỡ đăng ký."""
    session = getattr(_thread, "session", None)
    if session is None:
        session = _thread.session = requests.Session()
        session.max_redirects = 0
    try:
        webpush(
            {"endpoint": device.endpoint, "keys": {"p256dh": device.p256dh, "auth": device.auth}}, data,
            vapid_private_key=settings.web_push_private_key, vapid_claims={"sub": settings.web_push_subject},
            ttl=TTL, timeout=5, headers={"Urgency": "high"}, requests_session=session,
        )
    except WebPushException as exc:
        status = exc.response.status_code if exc.response is not None else None
        if status in (404, 410):
            return False
        # Không ghi địa chỉ thiết bị vào log.
        logger.warning("Dịch vụ đẩy từ chối thông báo (HTTP {}).", status)
    except Exception as exc:  # noqa: BLE001 - lỗi một thiết bị không chặn các thiết bị khác
        logger.warning("Không gửi được thông báo đẩy tới một thiết bị. ({})", type(exc).__name__)
    return True


class PushDispatcher:
    def __init__(self, factory, repository, send=send):
        self.factory = factory
        self.repository = repository
        self.send = send
        self.workers = ThreadPoolExecutor(max_workers=WORKERS, thread_name_prefix="push-send")

    def __enter__(self):
        return self

    def __exit__(self, *_error):
        self.workers.shutdown(cancel_futures=True)

    def dispatch_once(self, now, stopping=lambda: False):
        """Trả True khi có thể còn thông báo chờ. Đánh dấu trước rồi mới gửi: thà sót một lần rung còn hơn rung lặp."""
        with self.factory() as db, db.begin():
            ids = self.repository(db).claim(BATCH)
        if not ids:
            return False
        # Đọc xong là trả kết nối DB, không giữ trong lúc chờ mạng.
        with self.factory() as db:
            repo = self.repository(db)
            notices = defaultdict(list)
            for row in repo.unread(ids, now - MAX_AGE):
                notices[row.user_id].append(row)
            devices = repo.devices(list(notices)) if notices else []
            counts = repo.unread_counts({device.user_id for device in devices}) if devices else {}

        def deliver(device):
            for notice in notices[device.user_id][-MAX_PER_USER:]:
                if stopping():
                    break
                if not self.send(device, message(notice, counts.get(device.user_id, 0))):
                    return device.id
            return None

        gone = [device_id for device_id in self.workers.map(deliver, devices) if device_id is not None]
        if gone:
            with self.factory() as db, db.begin():
                self.repository(db).remove_expired(gone)
        return len(ids) == BATCH
