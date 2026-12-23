from calendar import monthrange
from datetime import datetime, timedelta

from app.core import clock
from app.models.assistant_shift import ShiftRequest

from .exceptions import ShiftConflict, ShiftDenied


def describe(s):
    return dict(id=s.id, name=s.name, start=clock.to_center_iso(s.starts_at),
                end=clock.to_center_iso(s.ends_at), owner=s.owner, kind=s.kind or "primary")


def month_bounds(now, month=None):
    start = datetime.strptime(month, "%Y-%m") if month else now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start, start + timedelta(days=monthrange(start.year, start.month)[1])


def credited_owner(shift):
    if shift.version is not None:
        return shift.confirmed
    return None if shift.locked else shift.owner


def matches(request, sessions):
    source = sessions.get(request.session_id)
    target = sessions.get(request.exchange_id)
    return (source and source.owner == request.sender_id and source.starts_at == request.starts_at
            and (not request.exchange_id or target and target.owner == request.recipient_id
                 and target.starts_at == request.exchange_at))


class ShiftService:
    def __init__(self, repo):
        self.repo = repo

    def assignment(self, class_id):
        group = self.repo.classroom(class_id) if class_id else None
        if class_id and not group:
            raise ShiftConflict("Lớp không còn tồn tại.")
        return dict(current=group.assistant_id if group else None, staff=self.repo.roster())

    def assign(self, class_id, data):
        with self.repo.transaction():
            staff = self.repo.lock_staff()
            group = self.repo.classroom(class_id, lock=True)
            now = clock.center_local_now()
            if not group or group.ends_at and group.ends_at <= now or data.assistant_id not in staff:
                raise ShiftConflict("Lớp hoặc trợ giảng không còn hoạt động.")
            if group.assistant_id == data.assistant_id:
                return
            if group.assistant_id != data.previous_id:
                raise ShiftConflict("Phân công đã thay đổi. Vui lòng tải lại.")
            self.repo.assign(group, data.assistant_id, now)

    def monthly(self, uid, month=None):
        now = clock.center_local_now()
        start, end = month_bounds(now, month)
        shifts = []
        completed = 0
        for s in self.repo.work_month(start, end, uid):
            if (credited_owner(s) if s.ends_at <= now else s.owner) != uid:
                continue
            completed += int(s.ends_at <= now)
            entry = describe(s)
            if s.owner != uid:
                entry.update(owner=uid, kind="cover")
            shifts.append(entry)
        return dict(completed=completed, month=start.strftime("%Y-%m"), now=clock.to_center_iso(now),
                    shifts=shifts)

    def board(self, uid):
        now = clock.center_local_now()
        staff = self.repo.roster()
        future = self.repo.period(now, now + timedelta(days=90))
        requests = [r for r in self.repo.pending(now)
                    if r.sender_id in staff and (not r.recipient_id or
                        r.recipient_id in staff and uid in (r.sender_id, r.recipient_id))]
        ids = {sid for r in requests for sid in (r.session_id, r.exchange_id) if sid}
        sessions = self.repo.by_id(ids) if ids else {}
        return dict(staff=staff, me=uid,
                    shifts=[describe(s) for s in future if s.owner in staff and s.starts_at > now],
                    requests=[dict(id=r.id, sender=r.sender_id, recipient=r.recipient_id,
                                   source=describe(sessions[r.session_id]),
                                   exchange=describe(sessions[r.exchange_id]) if r.exchange_id else None)
                              for r in requests if matches(r, sessions)])

    def reconfirm_moved(self, session_ids, now):
        """Called in the schedule transaction, after the final lesson times are known."""
        if not session_ids:
            return
        previous, pairs = self.repo.reset_moved(set(session_ids), now)
        if not previous:
            return
        staff = self.repo.roster()
        lessons = self.repo.by_id(list(previous))
        handled = set()
        for source_id, exchange_id in sorted(pairs):
            source, target = lessons.get(source_id), lessons.get(exchange_id)
            # Both halves went back to their main assistants; ask again for the whole exchange.
            if (source and target and previous.get(source_id) == target.owner and previous.get(exchange_id) == source.owner
                    and source.owner in staff and target.owner in staff and source.owner != target.owner):
                handled.update((source_id, exchange_id))
                self.repo.add(ShiftRequest(sender_id=source.owner, recipient_id=target.owner, session_id=source_id,
                                           exchange_id=exchange_id, starts_at=source.starts_at,
                                           exchange_at=target.starts_at, status="reconfirm", created_at=now))
                body = (f"{source.name} · {source.starts_at:%d/%m %H:%M} đổi với "
                        f"{target.name} · {target.starts_at:%d/%m %H:%M}")
                self.repo.notify([target.owner], "Xác nhận lại đổi ca theo giờ mới", body, now)
                self.repo.notify([source.owner], "Bạn phụ trách ca trong lúc chờ xác nhận", body, now)
        for lesson in lessons.values():
            recipient = previous[lesson.id]
            if lesson.id in handled or recipient == lesson.owner:
                continue
            body = f"{lesson.name} · {lesson.starts_at:%d/%m %H:%M}"
            if lesson.owner not in staff or recipient not in staff:
                self.repo.notify([recipient, lesson.owner], "Lịch dạy thay đã đổi", body, now, include_teachers=True)
                continue
            self.repo.add(ShiftRequest(sender_id=lesson.owner, recipient_id=recipient, session_id=lesson.id,
                                       starts_at=lesson.starts_at, status="reconfirm", created_at=now))
            self.repo.notify([recipient], "Xác nhận lại ca theo giờ mới", body, now)
            self.repo.notify([lesson.owner], "Bạn phụ trách ca trong lúc chờ xác nhận", body, now)

    def offer(self, uid, data):
        with self.repo.transaction():
            staff = self.repo.lock_staff()
            now = clock.center_local_now()
            rows = self.repo.by_id([data.session_id, data.exchange_id or 0])
            source = rows.get(data.session_id)
            target = rows.get(data.exchange_id)
            if uid not in staff or not source or source.owner != uid:
                raise ShiftDenied("Bạn không phụ trách ca này.")
            if source.starts_at <= now or data.recipient_id == uid or (
                data.recipient_id and data.recipient_id not in staff
            ):
                raise ShiftConflict("Ca hoặc người nhận không còn phù hợp.")
            if data.exchange_id and (not target or target.starts_at <= now or
                                     not data.recipient_id or target.owner != data.recipient_id):
                raise ShiftConflict("Ca đổi không hợp lệ.")
            for pending in self.repo.pending(now):
                if pending.session_id != source.id:
                    continue
                if matches(pending, self.repo.by_id([source.id, pending.exchange_id or 0])):
                    if (pending.sender_id, pending.recipient_id, pending.exchange_id) == (
                            uid, data.recipient_id, data.exchange_id):
                        return  # Gửi lại đúng yêu cầu đang chờ: coi như đã gửi.
                    raise ShiftConflict("Ca này đã có yêu cầu đang chờ.")
                pending.status, pending.resolved_at = "cancelled", now
            self.repo.add(ShiftRequest(sender_id=uid, recipient_id=data.recipient_id,
                                      session_id=source.id, exchange_id=data.exchange_id,
                                      starts_at=source.starts_at, exchange_at=target.starts_at if target else None,
                                      status="pending", created_at=now))
            recipients = {data.recipient_id} if data.recipient_id else staff - {uid}
            if not recipients:
                raise ShiftConflict("Chưa có trợ giảng khác nhận ca.")
            title = "Yêu cầu đổi ca" if target else "Nhờ làm thay"
            self.repo.notify(recipients, title, f"{source.name} · {source.starts_at:%d/%m %H:%M}", now)

    def decide(self, uid, request_id, action):
        with self.repo.transaction():
            staff = self.repo.lock_staff()
            r = self.repo.request(request_id)
            now = clock.center_local_now()
            done = {"accept": "accepted", "reject": "rejected", "cancel": "cancelled"}[action]
            if r and r.status == done and uid == (r.sender_id if action == "cancel" else r.recipient_id):
                return  # Gửi lại thao tác vừa làm (mất phản hồi, bấm hai lần): kết quả đã có.
            if not r or r.status not in ("pending", "reconfirm"):
                raise ShiftConflict("Yêu cầu đã được xử lý.")
            allowed = (uid == r.sender_id if action == "cancel" else
                       uid != r.sender_id and (uid == r.recipient_id or
                                               not r.recipient_id and action == "accept"))
            if uid not in staff or not allowed:
                raise ShiftDenied("Bạn không thể xử lý yêu cầu này.")
            if action == "accept":
                ids = [r.session_id] + ([r.exchange_id] if r.exchange_id else [])
                rows = self.repo.by_id(ids)
                if (r.sender_id not in staff or not matches(r, rows)
                        or any(s.starts_at <= now for s in rows.values())):
                    raise ShiftConflict("Lịch hoặc người phụ trách đã thay đổi.")
                if self.repo.overlaps(uid, rows[r.session_id], ids) or (
                    r.exchange_id and self.repo.overlaps(r.sender_id, rows[r.exchange_id], ids)
                ):
                    raise ShiftConflict("Trùng giờ với ca khác.")
                for other in self.repo.pending(now):
                    if other.id != r.id and (other.session_id in ids or other.exchange_id in ids):
                        other.status, other.resolved_at = "cancelled", now
                self.repo.set_owner(r.session_id, uid, "swap" if r.exchange_id else "cover")
                if r.exchange_id:
                    self.repo.set_owner(r.exchange_id, r.sender_id, "swap")
                r.recipient_id = uid
            r.status = {"accept": "accepted", "reject": "rejected", "cancel": "cancelled"}[action]
            r.resolved_at = now
            recipients = [r.sender_id] if action != "cancel" else ([r.recipient_id] if r.recipient_id else [])
            title = {"accept": "Đã nhận ca", "reject": "Yêu cầu bị từ chối", "cancel": "Đã hủy yêu cầu"}[action]
            body = f"Ca {r.starts_at:%d/%m %H:%M}"
            if action == "accept":
                names = self.repo.roster()
                body = f"{names[uid]} nhận {rows[r.session_id].name} · {r.starts_at:%d/%m %H:%M}"
                if r.exchange_id:
                    body += f". {names[r.sender_id]} nhận {rows[r.exchange_id].name} · {r.exchange_at:%d/%m %H:%M}"
            self.repo.notify(recipients, title, body, now, include_teachers=action == "accept")

    def class_duties(self, class_id, upcoming_only=False):
        if not self.repo.classroom(class_id):
            raise ShiftConflict("Không tìm thấy lớp học.")
        now = clock.center_local_now()
        staff = {s.id: dict(name=s.full_name, active=s.is_active) for s in self.repo.all_assistants()}
        sessions = {}
        for s in self.repo.class_work(class_id):
            ended = s.ends_at <= now
            if ended and upcoming_only:
                continue
            actual = credited_owner(s) if ended else s.owner
            kind = s.kind or "primary"
            if ended and s.version:
                kind = "confirmed" if actual else "excluded"
            elif ended and s.locked:
                kind = "pending"
            sessions[s.id] = dict(owner=s.owner, actual=actual, kind=kind, version=s.version or 0,
                                  ended=ended, start=clock.to_center_iso(s.starts_at), end=clock.to_center_iso(s.ends_at))
        return dict(staff=staff, sessions=sessions)

    def assign_lesson(self, teacher, sid, data, helper=None):
        with self.repo.transaction():
            staff = self.repo.lock_staff()
            if data.assistant_id not in staff:
                raise ShiftConflict("Trợ giảng không còn hoạt động.")
            if not self.repo.lock_lesson(sid):
                raise ShiftConflict("Buổi học không còn tồn tại.")
            lesson = self.repo.by_id([sid]).get(sid)
            now = clock.center_local_now()
            if not lesson or lesson.ends_at <= now:
                raise ShiftConflict("Buổi đã hủy hoặc kết thúc. Hãy tải lại để kiểm tra công.")
            # Đổi trợ giảng phụ trách lớp cũng khóa lock_staff trước, nên đọc lớp ở đây không bị lệch.
            if helper is not None and self.repo.classroom(lesson.class_id).assistant_id != helper:
                raise ShiftDenied("Chỉ phân công buổi của lớp bạn phụ trách.")
            if (data.starts_at != lesson.starts_at.replace(tzinfo=clock.CENTER_TZ)
                    or data.ends_at != lesson.ends_at.replace(tzinfo=clock.CENTER_TZ)):
                raise ShiftConflict("Giờ học hoặc trợ giảng đã thay đổi. Vui lòng tải lại.")
            uid = data.assistant_id
            if uid == lesson.owner:
                return  # Đã đúng người, kể cả khi gửi lại sau lần lưu trước.
            if lesson.owner != data.previous_id:
                raise ShiftConflict("Giờ học hoặc trợ giảng đã thay đổi. Vui lòng tải lại.")
            if self.repo.overlaps(uid, lesson, [sid]):
                raise ShiftConflict("Trợ giảng đã có ca trùng giờ.")
            for request in self.repo.pending(now):
                if sid in (request.session_id, request.exchange_id):
                    request.status, request.resolved_at = "cancelled", now
            self.repo.set_owner(sid, uid, "cover")
            self.repo.record_assignment(teacher, lesson, uid, "teaching_assistant" if helper else "teacher")
            body = f"{lesson.name} · {lesson.starts_at:%d/%m %H:%M}"
            self.repo.notify([uid], "Bạn được phân công một buổi học", body, now)
            if lesson.owner:
                self.repo.notify([lesson.owner], "Đã đổi người phụ trách buổi học", body, now)
