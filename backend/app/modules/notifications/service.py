from app.core import clock

from .repository import NotificationRepository
from .schemas import PAGE_SIZE, History, Notice


def shown_topic(topic):
    if topic.startswith("coach:"):
        return "score_reminder" if topic.startswith("coach:s:") else "attendance_reminder"
    return topic


def shown_href(topic, href):
    # A historical warning still needs to find a learner after recovery.
    if topic == "directory" and href and href.startswith("/teacher-students?q=HS"):
        return href.removesuffix("&attention=1")
    return href


class NotificationService:
    def __init__(self, repo: NotificationRepository):
        self.repo = repo

    def histories(self, uids, before, unread_only=False):
        pages = {uid: History(items=[], more=False, unread=0) for uid in uids}
        times = {}
        for row in self.repo.history(uids, before, PAGE_SIZE + 1, unread_only):
            page = pages[row.user_id]
            if not row.is_read:
                page.unread += 1
            if len(page.items) == PAGE_SIZE:
                page.more = True
                continue
            if row.created_at not in times:
                times[row.created_at] = clock.to_center_iso(row.created_at)
            page.items.append(Notice(id=row.id, topic=shown_topic(row.topic), title=row.title, body=row.body,
                                     href=shown_href(row.topic, row.href),
                                     created_at=times[row.created_at], is_read=row.is_read))
        # The badge counts every page, including newer messages when viewing an older page.
        partial = [uid for uid, page in pages.items() if before or page.more]
        if partial:
            counts = self.repo.unread_counts(partial)
            for uid in partial:
                pages[uid].unread = counts.get(uid, 0)
        return pages
