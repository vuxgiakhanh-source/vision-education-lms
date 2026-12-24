from collections import defaultdict
from datetime import datetime, time, timedelta
from hashlib import sha256
import json

from app.core import clock
from app.modules.exams.homework import attach_new_lessons, refresh_lesson_deadlines
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository
from app.modules.schedule.teacher.shift_transfers.service import ShiftService
from app.modules.sessions.teacher.service import HORIZON_MESSAGE, TEACHING_HOURS, beyond_horizon

from ..overview.exceptions import ClassConflict, ClassNotFound, InvalidSchedule
from ..overview.service import apply_content, grade_content
from .repository import WeeklyRepository


def _patterns(rows, now):
    groups = defaultdict(list)
    for row in rows:
        if row.status != "scheduled" or row.makeup_for_session_id or row.schedule_kind in ("exception", "single"):
            continue
        for key, hours in TEACHING_HOURS.items():
            if (row.starts_at.time(), row.ends_at.time()) == hours:
                groups[((row.starts_at.weekday() + 1) % 7, key)].append(row)
    result = {}
    for (day, key), items in sorted(groups.items(), key=lambda g: ((g[0][0]-1) % 7, TEACHING_HOURS[g[0][1]])):
        dates = {r.starts_at for r in items}
        # Legacy data has no provenance. Only infer consecutive occurrences.
        active = [r for r in items if r.starts_at > now and (
            r.schedule_kind == "weekly" or any(r.starts_at + timedelta(days=d) in dates for d in (-7, 7)))]
        if active:
            result[f"{day}:{key}"] = sorted(active, key=lambda r: r.starts_at)
    return result


def _describe(group, rows, now):
    if not group:
        raise ClassNotFound("Không tìm thấy lớp học.")
    patterns = _patterns(rows, now)
    slots = []
    for source, items in patterns.items():
        day, shift = source.split(":")
        slots.append(dict(source=source, weekday=int(day), shift=shift, first=items[0].starts_at.date(),
                          last=items[-1].starts_at.date(), count=len(items)))
    state = (group.id, group.starts_at, group.ends_at, slots,
             [(r.id, r.teaching_week, r.status, r.starts_at, r.ends_at, r.schedule_kind, r.topic,
               r.makeup_for_session_id, r.attendance_closed_at) for r in rows])
    return dict(revision=sha256(repr(state).encode()).hexdigest(), slots=slots, today=now.date(),
                end=group.ends_at.date() if group.ends_at else None,
                exceptions=sum(r.status == "scheduled" and r.starts_at > now for r in rows)
                - sum(len(items) for items in patterns.values())), patterns


def _times(day, shift):
    return tuple(datetime.combine(day, t) for t in TEACHING_HOURS[shift])


def _changes(data, patterns):
    first, last = data.first, data.last
    if first > last or last.year > 2100:
        raise InvalidSchedule("Kiểm tra ngày bắt đầu và kết thúc (đến năm 2100).")
    if data.mode == "append" and (len(data.slots) != 1 or data.slots[0].source
                                  or data.slots[0].weekday != (first.weekday()+1) % 7):
        raise InvalidSchedule("Hãy chọn một ca đúng ngày bắt đầu.")
    if len({(s.weekday, s.shift) for s in data.slots}) != len(data.slots):
        raise InvalidSchedule("Có hai lịch trùng thứ và ca.")
    added, moved, removed = [], {}, set()
    remaining = dict(patterns)
    for slot in data.slots:
        weekday = (slot.weekday - 1) % 7
        if slot.source is None:
            day = first + timedelta(days=(weekday-first.weekday()) % 7)
            if day > last:
                raise InvalidSchedule("Khoảng ngày chưa có thứ vừa thêm.")
            while day <= last:
                added.append(_times(day, slot.shift))
                if len(added) > 1000:
                    raise InvalidSchedule("Chỉ thêm tối đa 1.000 buổi mỗi lần.")
                day += timedelta(days=7)
            continue
        if slot.source not in remaining:
            raise ClassConflict("Lịch gốc không khớp. Hãy mở lại lịch.")
        for row in remaining.pop(slot.source):
            old = row.starts_at.date()
            if first <= old <= last:
                day = old + timedelta(days=weekday-old.weekday())
                if not first <= day <= last:
                    raise InvalidSchedule(f"Buổi {old:%d/%m} sẽ sang {day:%d/%m}. Hãy mở rộng khoảng ngày.")
                times = _times(day, slot.shift)
                if times[0] != row.starts_at:
                    moved[row.id] = times
    if data.mode == "edit":
        removed = {r.id for items in remaining.values() for r in items if first <= r.starts_at.date() <= last}
    return sorted(added), moved, removed


def _numbers(rows, added, moved, removed):
    # Each cancelled session shares its position with its makeup. Leave gaps in historical data intact.
    dates = {}
    for r in rows:
        if r.status == "scheduled" or r.teaching_week not in dates:
            dates[r.teaching_week] = moved[r.id][0] if r.id in moved else r.starts_at
    dropped = {r.teaching_week for r in rows if r.id in removed}
    order = [(start, week) for week, start in dates.items() if week not in dropped]
    order.extend((start, -i) for i, (start, _) in enumerate(added))
    if not order:
        return {}, []
    order.sort()
    positions = iter(sorted(n for n in dates if n not in dropped))
    new = {}
    delta = 0
    for _, key in order:
        if key <= 0:
            new[key] = max(new.values(), default=0) + 1
            delta += 1
        else:
            original = next(positions)
            new[key] = original + delta - sum(n < original for n in dropped)
    return ({r.id: new[r.teaching_week] for r in rows if r.teaching_week not in dropped
             and new[r.teaching_week] != r.teaching_week}, [new[-i] for i in range(len(added))])


class WeeklyService:
    def __init__(self, repo: WeeklyRepository):
        self.repo = repo

    def current(self, cid):
        with self.repo.transaction():
            return _describe(*self.repo.snapshot(cid, False), clock.center_local_now())[0]

    def plan(self, cid, data, *, save):
        teachers = self.repo.teacher_ids() if save else []
        with self.repo.transaction():
            if save and not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            group, rows = self.repo.snapshot(cid, save)
            now = clock.center_local_now()
            if (save and data.request_id and group is not None
                    and group.weekly_request_id == str(data.request_id) and group.weekly_result):
                return json.loads(group.weekly_result)  # Gửi lại lần lưu vừa xong (mất phản hồi, bấm lại).
            state, patterns = _describe(group, rows, now)
            if data.revision != state["revision"]:
                raise ClassConflict("Lịch lớp đã thay đổi. Đóng và mở lại để xem lịch mới.")
            if group.ends_at and group.ends_at <= now or data.first < now.date():
                raise InvalidSchedule("Chỉ chỉnh lịch sắp tới của lớp đang mở.")
            added, moved, removed = _changes(data, patterns)
            times = sorted(added + list(moved.values()))
            # Bỏ ca tới ngày xa vẫn được; chỉ chặn buổi mới hoặc buổi dời ra ngoài 2 năm tới.
            if times and beyond_horizon(times[-1][0].date(), now):
                raise InvalidSchedule(HORIZON_MESSAGE)
            if times:
                if times[0][0] <= now or times[0][0] < group.starts_at:
                    raise InvalidSchedule("Ca học đã bắt đầu hoặc nằm trước ngày mở lớp.")
                busy = iter(self.repo.overlaps(times[0][0], times[-1][1], set(moved) | removed))
                other = next(busy, None)
                for start, end in times:
                    while other and other[1] <= start:
                        other = next(busy, None)
                    if other and other[0] < end:
                        raise ClassConflict(f"Trùng lịch lớp {other[2]} ngày {start:%d/%m/%Y} lúc {start:%H:%M}.")
            numbers, new = _numbers(rows, added, moved, removed) if times or removed else ({}, [])
            affected = set(moved) | removed | set(numbers)
            for r in rows:
                if r.id in affected and (r.attendance_closed_at or r.starts_at <= now):
                    raise ClassConflict("Không thể thay đổi buổi đã bắt đầu hoặc đã chốt điểm danh.")
                if r.id in removed and (r.topic != "Chưa cập nhật nội dung" or r.attendance_note
                                        or r.is_review or r.has_algebra or r.has_geometry):
                    raise ClassConflict(f"Buổi {r.starts_at:%d/%m} đã có nội dung. Hãy kiểm tra riêng.")
            if self.repo.has_transfers(list(affected)):
                raise ClassConflict("Có học sinh chuyển buổi. Kiểm tra chuyển buổi trước khi chỉnh lịch.")
            reason = self.repo.protected(affected, removed)
            if reason:
                raise ClassConflict(reason)
            if self.repo.recorded_lessons(list(numbers)):
                raise ClassConflict("Không thể đổi số thứ tự của buổi đã ghi dữ liệu hoặc gắn phiếu điểm.")
            weeks = set(new) | set(numbers.values())
            content = grade_content(self.repo, group.grade, weeks, now, cid, save=save)
            # A shorter schedule must not silently discard a prepared lesson at the tail.
            retained = {numbers.get(r.id, r.teaching_week) for r in rows if r.id not in removed} | set(new)
            if any(r.teaching_week not in retained and r.topic.strip() not in ("", "Chưa cập nhật nội dung")
                   for r in rows):
                raise ClassConflict("Bỏ ca sẽ làm mất bài đã chuẩn bị ở cuối lịch.")
            details = [(start, f"Thêm {start:%d/%m/%Y · %H:%M} · Buổi {n}") for (start, _), n in zip(added, new)]
            for r in rows:
                if r.id in moved:
                    details.append((r.starts_at, f"Dời {r.starts_at:%d/%m/%Y · %H:%M} → {moved[r.id][0]:%d/%m/%Y · %H:%M}"))
                if r.id in removed:
                    details.append((r.starts_at, f"Bỏ {r.starts_at:%d/%m/%Y · %H:%M}"))
            if save and details:
                # Keep inferred series recognizable after a partial edit isolates an occurrence.
                for items in patterns.values():
                    if any(r.id in moved or r.id in removed for r in items):
                        for r in items:
                            r.schedule_kind = "weekly"
                self._apply(group, rows, added, moved, removed, numbers, new, content, now)
            result = dict(added=len(added), moved=len(moved), removed=len(removed),
                          renumbered=len(numbers), details=[s for _, s in sorted(details)])
            if save and details and data.request_id:
                group.weekly_request_id, group.weekly_result = str(data.request_id), json.dumps(result, ensure_ascii=False)
            return result

    def _apply(self, group, rows, added, moved, removed, numbers, new, content, now):
        db = self.repo.db
        old = {r.id: r.starts_at for r in rows if r.id in moved or r.id in removed}
        before = self.repo.recipients(list(old), group.grade, now)
        for r in rows:
            if r.id in removed:
                r.status, r.teaching_week = "cancelled", None
            if r.id in numbers:
                r.teaching_week = numbers[r.id]
            if r.id in moved:
                r.starts_at, r.ends_at = moved[r.id]
                r.schedule_kind = "weekly"
        created = [self.repo.add_sessions(group.id, [pair], n)[0] for pair, n in zip(added, new)]
        apply_content(created + [r for r in rows if r.id in numbers], content)
        times = added + list(moved.values())
        if times and group.ends_at:
            group.ends_at = max(group.ends_at, datetime.combine(max(times)[1].date(), time(23, 59, 59)))
        db.flush()
        if moved:
            ShiftService(ShiftRepository(db)).reconfirm_moved(list(moved), now)
            refresh_lesson_deadlines(db, list(moved), now)
        if created:
            attach_new_lessons(db, group, now)
        current = {r.id: r.starts_at for r in created}
        current.update({k: v[0] for k, v in moved.items()})
        after = self.repo.recipients(list(current), group.grade, now)
        self._notify(group.name, before, after, old, current, now)

    def _notify(self, name, before, after, old, current, now):
        pupils, staff = defaultdict(set), defaultdict(set)
        for students, assistants in (before, after):
            for sid, users in students.items():
                for uid in users:
                    pupils[uid].add(sid)
            for sid, uid in assistants.items():
                staff[uid].add(sid)

        def message(ids):
            first = min(current.get(i) or old[i] for i in ids)
            return first, f"Lớp {name} thay đổi lịch {len(ids)} buổi, từ {first:%d/%m/%Y}. Xem lịch mới."

        batches = defaultdict(set)
        for uid, ids in pupils.items():
            batches[message(ids)].add(uid)
        self.repo.notify(batches, {uid: message(ids) for uid, ids in staff.items()}, now)
