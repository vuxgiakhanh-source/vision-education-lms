from datetime import timedelta

from sqlalchemy import case, func, or_, select

from app.core.activity import record
from app.core.enums.user_role import TEACHING_STAFF, UserRole
from app.models.assistant_shift import AssistantShift as Shift, ShiftRequest
from app.models.classroom import Class
from app.models.payroll import AssistantLock, WorkDecision
from app.models.schedule import ClassSession as Lesson
from app.models.user import User
from app.modules.notifications.repository import NotificationRepository


def duty_owner(shift_assistant=Shift.assistant_id):
    return func.coalesce(shift_assistant, case(
        (or_(Class.assigned_at.is_(None), Lesson.starts_at >= Class.assigned_at), Class.assistant_id)
    ))


class ShiftRepository:
    def __init__(self, db):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def lock_staff(self):
        # Match the order used for class creation and schedule changes.
        rows = self.db.scalars(select(User).where(User.role.in_(TEACHING_STAFF))
                               .order_by(User.id).with_for_update())
        return {u.id for u in rows if u.role == UserRole.TEACHING_ASSISTANT and u.is_active}

    def roster(self):
        return dict(self.db.execute(select(User.id, User.full_name).where(
            User.role == UserRole.TEACHING_ASSISTANT, User.is_active.is_(True)
        ).order_by(User.full_name, User.id)).all())

    def classroom(self, class_id, lock=False):
        return self.db.get(Class, class_id, with_for_update=lock)

    def sessions(self, *conditions):
        query = (select(Lesson.id, Lesson.class_id, Class.name, Lesson.starts_at, Lesson.ends_at,
                        duty_owner().label("owner"), Shift.kind)
                 .select_from(Lesson).join(Class, Class.id == Lesson.class_id)
                 .outerjoin(Shift, Shift.session_id == Lesson.id)
                 .where(Lesson.status == "scheduled", *conditions)
                 .order_by(Lesson.starts_at, Lesson.id))
        return self.db.execute(query).all()

    def period(self, start, end, owner=None):
        conditions = [Lesson.starts_at >= start, Lesson.starts_at < end]
        if owner is not None:
            conditions.append(duty_owner() == owner)
        return self.sessions(*conditions)

    def work(self, *conditions):
        owner = duty_owner()
        locked = select(AssistantLock.id).where(
            AssistantLock.assistant_id == owner, AssistantLock.since <= Lesson.starts_at,
            or_(AssistantLock.until.is_(None), AssistantLock.until > Lesson.starts_at),
        ).correlate(Lesson, Class, Shift).exists()
        query = (select(
            Lesson.id, Lesson.class_id, Class.name, Lesson.starts_at, Lesson.ends_at,
            owner.label("owner"), Shift.kind, locked.label("locked"),
            WorkDecision.assistant_id.label("confirmed"), WorkDecision.reason, WorkDecision.version,
        ).select_from(Lesson).join(Class, Class.id == Lesson.class_id)
            .outerjoin(Shift, Shift.session_id == Lesson.id)
            .outerjoin(WorkDecision, WorkDecision.session_id == Lesson.id)
            .where(Lesson.status == "scheduled", *conditions)
            .order_by(Lesson.starts_at, Lesson.id))
        return self.db.execute(query).all()

    def work_month(self, start, end, uid=None):
        conditions = [Lesson.starts_at >= start, Lesson.starts_at < end]
        if uid is not None:
            conditions.append(or_(duty_owner() == uid, WorkDecision.assistant_id == uid))
        return self.work(*conditions)

    def by_id(self, ids):
        return {s.id: s for s in self.sessions(Lesson.id.in_(ids))}

    def overlaps(self, uid, lesson, excluded):
        return bool(self.sessions(duty_owner() == uid, Lesson.id.not_in(excluded),
                                  Lesson.starts_at < lesson.ends_at, Lesson.ends_at > lesson.starts_at))

    def assign(self, group, uid, now):
        previous = group.assistant_id
        # Snapshot previous responsibility only for lessons that have already begun.
        if group.assistant_id:
            for s in self.sessions(Lesson.class_id == group.id, Lesson.starts_at <= now,
                                   Shift.session_id.is_(None), duty_owner().is_not(None)):
                self.set_owner(s.id, s.owner, "primary")
        group.assistant_id = uid
        # MySQL stores lesson starts and assignment cutoffs to whole seconds.
        # Use the first eligible second so a late assignment cannot round back into a lesson.
        group.assigned_at = now + timedelta(microseconds=1_000_000 - now.microsecond) if now.microsecond else now

        self.notify([uid], "Bạn được phân công phụ trách lớp", group.name, now)
        if previous:
            self.notify([previous], "Đã thay đổi trợ giảng phụ trách", group.name, now)

    def set_owner(self, session_id, uid, kind):
        if kind == "cover":
            primary = self.db.scalar(select(Class.assistant_id).join(Lesson, Lesson.class_id == Class.id)
                                     .where(Lesson.id == session_id, or_(Class.assigned_at.is_(None),
                                                                         Lesson.starts_at >= Class.assigned_at)))
            if primary == uid:
                # Returning a covered shift restores normal class ownership.
                old = self.db.get(Shift, session_id)
                if old is not None:
                    self.db.delete(old)
                return
        self.db.merge(Shift(session_id=session_id, assistant_id=uid, kind=kind))

    def pending(self, now):
        return self.db.scalars(select(ShiftRequest).where(
            ShiftRequest.status.in_(("pending", "reconfirm")), ShiftRequest.starts_at > now,
            or_(ShiftRequest.exchange_at.is_(None), ShiftRequest.exchange_at > now)
        ).order_by(ShiftRequest.id.desc())).all()

    def accepted_swaps(self, ids, now):
        """Latest accepted swap behind each moved lesson that is still held as a swap.

        Returns (source, exchange) pairs as in the original request. The partner lesson is included
        only if it has not started, so a lesson that already happened keeps its owner.
        """
        held = set(self.db.scalars(select(Shift.session_id).where(Shift.session_id.in_(ids), Shift.kind == "swap")))
        pairs = set()
        for sid in sorted(held):
            deal = self.db.scalar(select(ShiftRequest).where(
                ShiftRequest.status == "accepted", ShiftRequest.exchange_id.is_not(None),
                or_(ShiftRequest.session_id == sid, ShiftRequest.exchange_id == sid),
            ).order_by(ShiftRequest.id.desc()).limit(1))
            if deal is None:
                continue
            partner = deal.exchange_id if deal.session_id == sid else deal.session_id
            if partner in ids or self.db.scalar(select(Lesson.id).join(Shift, Shift.session_id == Lesson.id).where(
                Lesson.id == partner, Shift.kind == "swap", Lesson.starts_at > now,
            )):
                pairs.add((deal.session_id, deal.exchange_id))
        return pairs

    def reset_moved(self, ids, now):
        """Return previous holders of reset lessons and the swaps to reconfirm as a whole."""
        # Schedule adjustments and shift decisions both hold the teacher row.
        previous = {}
        pairs = self.accepted_swaps(ids, now)
        ids = set(ids) | {sid for pair in pairs for sid in pair}
        affected = select(ShiftRequest).where(
            ShiftRequest.status.in_(("pending", "reconfirm")),
            or_(ShiftRequest.session_id.in_(ids), ShiftRequest.exchange_id.in_(ids)),
        ).order_by(ShiftRequest.id).with_for_update()
        for request in self.db.scalars(affected):
            if request.status == "reconfirm" and request.session_id in ids:
                previous[request.session_id] = request.recipient_id
            request.status, request.resolved_at = "cancelled", now
            self.notify([request.sender_id, request.recipient_id], "Lịch dạy đã đổi",
                        "Yêu cầu theo giờ cũ đã hủy. Hãy kiểm tra lại lịch.", now)
        for shift in self.db.scalars(select(Shift).where(Shift.session_id.in_(ids),
                                                        Shift.kind.in_(("cover", "swap"))).with_for_update()):
            previous[shift.session_id] = shift.assistant_id
            self.db.delete(shift)
        self.db.flush()
        return previous, pairs

    def add(self, request):
        self.db.add(request)

    def notify(self, recipients, title, body, now, include_teachers=False):
        ids = set(recipients)
        if include_teachers:
            ids.update(self.db.scalars(select(User.id).where(User.role == UserRole.TEACHER, User.is_active.is_(True))))
        NotificationRepository(self.db).teacher_messages(
            [(uid, "schedule", title, body, "/teacher-schedule", None) for uid in ids], now
        )

    def request(self, request_id):
        return self.db.get(ShiftRequest, request_id, with_for_update=True)

    def class_work(self, class_id):
        return self.work(Lesson.class_id == class_id)

    def all_assistants(self):
        return self.db.execute(select(User.id, User.full_name, User.is_active)
                               .where(User.role == UserRole.TEACHING_ASSISTANT).order_by(User.full_name)).all()

    def lock_lesson(self, sid):
        return self.db.get(Lesson, sid, with_for_update=True)

    def record_assignment(self, teacher, lesson, uid, role="teacher"):
        record(self.db, teacher, role, "Lịch dạy", "Phân công theo buổi", f"Buổi #{lesson.id}",
               204, None, {"Trợ giảng": [lesson.owner, uid]})
