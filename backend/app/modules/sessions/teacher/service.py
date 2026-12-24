from collections import defaultdict
from datetime import date, datetime, time, timedelta

from app.core import clock
from app.models.schedule import ClassSession
from app.modules.exams.homework import bind_makeup_homework, refresh_lesson_deadlines
from app.modules.schedule.teacher.shift_transfers.repository import ShiftRepository
from app.modules.schedule.teacher.shift_transfers.service import ShiftService
from app.modules.notifications.student import (
    assignments,
    schedule_changes,
    schedule_notice,
)

from .exceptions import (
    FixedSlotTakenError,
    InvalidScheduleChangeError,
    ScheduleChangeConflictError,
    SessionNotFoundError,
    SessionTimeChangedError,
    SessionTopicChangedError,
    SlotTakenError,
)
from .repository import ScheduleAdjustmentRepository, TeachingSessionRepository
from .schemas import (
    CancelledSessionResponse,
    CancelSessionRequest,
    CancelSessionResponse,
    ChangeFixedSlotRequest,
    ChangeFixedSlotResponse,
    MakeupSessionRequest,
    MakeupSessionResponse,
    MoveSessionRequest,
    SessionTime,
    SwapSessionsRequest,
    TeachingSessionResponse,
    UpdateSessionTopicRequest,
)

TEACHING_HOURS = {
    "morning": (time(7, 30), time(10, 30)),
    "afternoon": (time(14), time(17)),
    "evening": (time(18), time(21)),
}

# Lịch chỉ xếp trong 2 năm tới. Ngày nhập nhầm như năm 9999 không được kéo dài ngày kết thúc lớp.
HORIZON_MESSAGE = "Chỉ xếp lịch trong vòng 2 năm tính từ hôm nay."


def beyond_horizon(day: date, now: datetime) -> bool:
    today = now.date()
    try:
        limit = today.replace(year=today.year + 2)
    except ValueError:  # 29/02 -> 28/02 hai năm sau.
        limit = today.replace(year=today.year + 2, day=28)
    return day > limit


def shift_slot(day: date, shift: str) -> SessionTime:
    start, end = TEACHING_HOURS[shift]
    return SessionTime(starts_at=datetime.combine(day, start), ends_at=datetime.combine(day, end))


class TeachingSessionService:
    def __init__(self, repository: TeachingSessionRepository):
        self.repository = repository

    def get_session_detail(self, session_id: int) -> TeachingSessionResponse:
        session = self.repository.get_session(session_id)
        if session is None:
            raise SessionNotFoundError("Không tìm thấy buổi dạy")
        return TeachingSessionResponse.model_validate(session)

    def update_topic(self, session_id: int, request: UpdateSessionTopicRequest, teacher_id: int) -> None:
        with self.repository.transaction():
            self.repository.lock_topic_writer(teacher_id)
            session = self.repository.lock_scheduled_session(session_id)
            if session is None or not self.repository.owns_class(session.class_id):
                raise SessionNotFoundError("Buổi dạy không còn trong lịch.")
            current = (session.topic or "").strip()
            if "expected_week" in request.model_fields_set and request.expected_week != session.teaching_week:
                raise SessionTopicChangedError()
            if current not in (request.previous_topic, request.topic):
                raise SessionTopicChangedError()
            now = clock.center_local_now()
            grade = self.repository.active_grade(session.class_id, now)
            if not grade or session.teaching_week is None:
                session.topic = request.topic
                return
            peers = self.repository.grade_lessons(grade, [session.teaching_week], now, lock=True)
            # An explicit edit resolves legacy differences in favor of the selected class.
            for lesson, _ in peers:
                lesson.topic = request.topic


class SessionAdjustmentService:
    """Dời, hoán đổi, cho nghỉ và xếp bù buổi dạy. Mọi thao tác khoá giáo viên rồi mới khoá buổi."""

    def __init__(self, repository: ScheduleAdjustmentRepository):
        self.repository = repository

    def move_session(self, teacher_id: int, session_id: int, request: MoveSessionRequest) -> None:
        target = shift_slot(request.target_date, request.target_shift)
        with self.repository.transaction():
            self.repository.lock_teacher(teacher_id)
            sessions = self.repository.lock_affected_class_sessions([session_id])
            session = scheduled_session(sessions, session_id)
            require_own(self.repository, session.class_id)
            if matches_time(session, target):
                return

            now = clock.center_local_now()
            started = require_untaught(self.repository, session, request.expected_time, now)
            if target.starts_at <= now:
                raise ScheduleChangeConflictError("Chọn một ca dạy chưa bắt đầu.")
            if beyond_horizon(request.target_date, now):
                raise InvalidScheduleChangeError(HORIZON_MESSAGE)
            taken = self.repository.overlapping(target.starts_at, target.ends_at, [session.id])
            if taken:
                other = taken[0]
                # Chỉ đề nghị tráo khi đúng một buổi lớp khác chiếm ca và cả hai buổi còn đổi được.
                if (len(taken) == 1 and not started and other.class_id != session.class_id
                        and other.starts_at > now and not self.repository.has_attendance(other.id)):
                    raise SlotTakenError({
                        "session_id": other.id, "class_name": other.class_name,
                        "starts_at": other.starts_at.isoformat(), "ends_at": other.ends_at.isoformat(),
                    })
                raise ScheduleChangeConflictError("Ca mới trùng giờ với một buổi dạy khác.")

            released = set()
            if started:
                self.repository.reopen_untaught(session)
                released.add(session.id)
            apply_schedule_change(self.repository, sessions, {session.id: target}, now, released=released)

    def swap_sessions(self, teacher_id: int, session_id: int, request: SwapSessionsRequest) -> None:
        other_id = request.other_session_id
        if session_id == other_id:
            raise InvalidScheduleChangeError("Chọn hai buổi dạy khác nhau.")

        session_ids = [session_id, other_id]
        with self.repository.transaction():
            self.repository.lock_teacher(teacher_id)
            sessions = self.repository.lock_affected_class_sessions(session_ids)
            source = scheduled_session(sessions, session_id)
            other = scheduled_session(sessions, other_id)
            require_own(self.repository, source.class_id)  # Lớp còn lại có thể là bất kỳ lớp nào (người dùng chốt 24/12).
            if source.class_id == other.class_id:
                # Buổi trong một lớp luôn theo thứ tự bài; đổi giờ cho nhau rồi xếp lại thì không có gì thay đổi.
                raise InvalidScheduleChangeError(
                    "Hai buổi cùng lớp luôn dạy theo thứ tự bài nên không hoán đổi được. Dùng Dời buổi để đổi ngày.")
            if matches_time(source, request.expected_other_time) and matches_time(other, request.expected_time):
                return

            now = clock.center_local_now()
            require_adjustable(self.repository, source, request.expected_time, now)
            require_adjustable(self.repository, other, request.expected_other_time, now)
            if (
                (source.starts_at < other.ends_at and other.starts_at < source.ends_at)
                or self.repository.has_overlap(source.starts_at, source.ends_at, session_ids)
                or self.repository.has_overlap(other.starts_at, other.ends_at, session_ids)
            ):
                raise ScheduleChangeConflictError("Lịch sau khi hoán đổi bị trùng giờ.")

            apply_schedule_change(self.repository, sessions, {
                source.id: SessionTime(starts_at=other.starts_at, ends_at=other.ends_at),
                other.id: SessionTime(starts_at=source.starts_at, ends_at=source.ends_at),
            }, now)

    def change_fixed_slot(
        self, teacher_id: int, session_id: int, request: ChangeFixedSlotRequest
    ) -> ChangeFixedSlotResponse:
        """Đổi lịch cố định từ buổi được chọn: mọi buổi sau đó cùng thứ, cùng giờ chuyển sang khung mới trong tuần của nó.

        Buổi đã dời lẻ sang thứ hoặc giờ khác giữ nguyên, và lớp 2 buổi/tuần chỉ đổi khung được chọn.
        """
        with self.repository.transaction():
            self.repository.lock_teacher(teacher_id)
            sessions = self.repository.lock_affected_class_sessions([session_id])
            session = scheduled_session(sessions, session_id)
            require_own(self.repository, session.class_id)

            def target(item: ClassSession) -> SessionTime:
                monday = item.starts_at.date() - timedelta(days=item.starts_at.weekday())
                return shift_slot(monday + timedelta(days=(request.target_weekday - 1) % 7), request.target_shift)

            if matches_time(session, target(session)):
                return ChangeFixedSlotResponse(changed_sessions=0)  # Gửi lại, hoặc chọn đúng khung đang học.

            now = clock.center_local_now()
            require_adjustable(self.repository, session, request.expected_time, now)

            def slot_of(item: ClassSession):
                return item.starts_at.weekday(), item.starts_at.time(), item.ends_at.time()

            targets = {
                item.id: target(item) for item in sessions.values()
                if item.starts_at >= session.starts_at and slot_of(item) == slot_of(session)
                and (item.id == session.id or (item.schedule_kind not in ("single", "exception")
                                               and item.makeup_for_session_id is None))
            }
            if targets[session.id].starts_at <= now:
                raise ScheduleChangeConflictError("Khung mới của tuần này đã qua. Chọn áp dụng từ buổi của tuần sau.")
            blockers = {
                row.id: row for slot in targets.values()
                for row in self.repository.overlapping(slot.starts_at, slot.ends_at, list(targets))
            }
            if not blockers:
                apply_schedule_change(self.repository, sessions, targets, now, fixed=True)
                return ChangeFixedSlotResponse(changed_sessions=len(targets))

            busy = sorted({row.starts_at for row in blockers.values()})
            days = ", ".join(f"{day:%d/%m/%Y}" for day in busy[:3])
            more = f" và {len(busy) - 3} ngày khác" if len(busy) > 3 else ""
            other_classes = {row.class_id for row in blockers.values()}
            if len(other_classes) != 1 or session.class_id in other_classes:
                raise ScheduleChangeConflictError(f"Khung mới trùng giờ với buổi dạy khác vào {days}{more}.")

            # Tráo: lịch cố định của lớp kia chuyển sang khung cũ trong cùng tuần, từ buổi đầu tiên bị trùng.
            first = min(blockers.values(), key=lambda row: row.starts_at)
            sessions = self.repository.lock_affected_class_sessions([session.id, first.id])
            first_lesson = sessions[first.id]

            def old_slot(item: ClassSession) -> SessionTime:
                monday = item.starts_at.date() - timedelta(days=item.starts_at.weekday())
                day = monday + timedelta(days=session.starts_at.weekday())
                return SessionTime(starts_at=datetime.combine(day, session.starts_at.time()),
                                   ends_at=datetime.combine(day, session.ends_at.time()))

            swapped = {
                item.id: old_slot(item) for item in sessions.values()
                if item.class_id == first.class_id and (item.id in blockers or (
                    item.starts_at >= first_lesson.starts_at and slot_of(item) == slot_of(first_lesson)
                    and item.schedule_kind not in ("single", "exception") and item.makeup_for_session_id is None))
            }
            moved = [*targets, *swapped]
            stuck = sorted(
                sessions[item_id].starts_at for item_id, slot in swapped.items()
                if sessions[item_id].starts_at <= now or self.repository.has_attendance(item_id)
                or slot.starts_at <= now or self.repository.has_overlap(slot.starts_at, slot.ends_at, moved)
            )
            if stuck:
                stuck_days = ", ".join(f"{day:%d/%m/%Y}" for day in stuck[:3])
                stuck_more = f" và {len(stuck) - 3} ngày khác" if len(stuck) > 3 else ""
                raise ScheduleChangeConflictError(
                    f"Khung mới trùng lịch lớp {first.class_name} vào {days}{more}. Không tráo được vì buổi"
                    f" {stuck_days}{stuck_more} của lớp {first.class_name} đã bắt đầu, đã điểm danh"
                    " hoặc khung cũ tuần đó đã có buổi khác.")
            if request.swap_with_class_id != first.class_id:
                raise FixedSlotTakenError({
                    "class_id": first.class_id, "class_name": first.class_name,
                    "sessions": len(swapped), "first_date": first.starts_at.date().isoformat(),
                })

            apply_schedule_change(self.repository, sessions, {**targets, **swapped}, now, fixed=True)
            return ChangeFixedSlotResponse(changed_sessions=len(targets), swapped_sessions=len(swapped))

    def cancel_session(self, teacher_id: int, session_id: int, request: CancelSessionRequest) -> CancelSessionResponse:
        """Nghỉ một tuần từ buổi được chọn, giữ nguyên mã buổi và thứ tự bài."""
        with self.repository.transaction():
            self.repository.lock_teacher(teacher_id)
            sessions = self.repository.lock_affected_class_sessions([session_id])
            session = scheduled_session(sessions, session_id)
            require_own(self.repository, session.class_id)
            week = timedelta(weeks=1)
            expected = request.expected_time
            if session.starts_at - expected.starts_at == session.ends_at - expected.ends_at == week:
                return CancelSessionResponse(returned_students=0)  # Gửi lại cùng yêu cầu.
            if not matches_time(session, expected):
                raise SessionTimeChangedError()

            now = clock.center_local_now()
            lessons = sorted((s for s in sessions.values() if s.starts_at >= session.starts_at),
                             key=lambda s: s.starts_at)
            ids = [s.id for s in lessons]
            started = require_untaught(self.repository, session, expected, now)
            if started and session.starts_at + week <= now:
                raise ScheduleChangeConflictError("Buổi này đã qua hơn 1 tuần. Dùng Dời buổi để chọn ca mới.")
            later = [s for s in lessons if s.id != session.id]
            if (any(s.starts_at <= now or s.attendance_closed_at is not None for s in later)
                    or self.repository.any_attendance([s.id for s in later])):
                raise ScheduleChangeConflictError("Không thể dồn lịch vì có buổi đã bắt đầu hoặc đã điểm danh.")
            if max(s.ends_at for s in lessons) > datetime.max - week:
                raise ScheduleChangeConflictError("Ngày học mới vượt quá giới hạn cho phép.")

            # All slots move by the same offset. Exclude the entire chain, including occupied next weeks.
            busy = iter(self.repository.other_slots(
                session.starts_at + week, max(s.ends_at for s in lessons) + week, ids,
            ))
            other = next(busy, None)
            for lesson in lessons:
                start = lesson.starts_at + week
                while other and other.ends_at <= start:
                    other = next(busy, None)
                if other and other.starts_at < lesson.ends_at + week:
                    raise ScheduleChangeConflictError(f"Trùng lịch dạy ngày {start:%d/%m/%Y} lúc {start:%H:%M}.")

            if started:
                self.repository.reopen_untaught(session)
            schedule_changes(self.repository.db, {s.id: (s.starts_at, s.starts_at + week) for s in lessons},
                             now, postponed=True)
            returned = self.repository.release_transfers_into([session.id], now)
            if len(ids) > 1:
                self.repository.require_transfer_confirmation([sid for sid in ids if sid != session.id])
            for lesson in lessons:
                lesson.starts_at += week
                lesson.ends_at += week
            ShiftService(ShiftRepository(self.repository.db)).reconfirm_moved(ids, now)
            refresh_lesson_deadlines(self.repository.db, ids, now)
            self.repository.extend_class_end(session.class_id, lessons[-1].starts_at.date())
            return CancelSessionResponse(returned_students=returned)

    def list_cancelled(self, class_id: int) -> list[CancelledSessionResponse]:
        require_own(self.repository, class_id)
        if self.repository.class_ended(class_id, clock.center_local_now()):
            return []  # Lớp đã kết thúc không còn buổi nào cần dạy bù.
        return [CancelledSessionResponse.model_validate(row) for row in self.repository.cancelled_without_makeup(class_id)]

    def add_makeup(self, teacher_id: int, cancelled_id: int, request: MakeupSessionRequest) -> MakeupSessionResponse:
        target = shift_slot(request.target_date, request.target_shift)
        with self.repository.transaction():
            # Cùng thứ tự khoá với dời, hoán đổi và cho nghỉ: giáo viên, rồi buổi dạy.
            self.repository.lock_teacher(teacher_id)
            cancelled = self.repository.lock_session(cancelled_id)
            if cancelled is None or cancelled.teaching_week is None:
                raise SessionNotFoundError("Không tìm thấy buổi đã nghỉ.")
            require_own(self.repository, cancelled.class_id)
            if cancelled.status != "cancelled":
                raise ScheduleChangeConflictError("Buổi này chưa bị cho nghỉ nên không cần buổi bù.")
            sessions = self.repository.lock_affected_class_sessions([cancelled.id])
            existing = self.repository.find_makeup(cancelled_id)
            if existing is not None:
                if existing.status != "scheduled":
                    raise ScheduleChangeConflictError("Buổi bù đã bị cho nghỉ. Hãy mở buổi đã nghỉ mới nhất.")
                if existing.makeup_requested_at == target.starts_at:
                    return self._makeup_response(existing)
                raise ScheduleChangeConflictError("Bài của buổi này đã có buổi bù trong lịch.")

            now = clock.center_local_now()
            if self.repository.class_ended(cancelled.class_id, now):
                raise ScheduleChangeConflictError("Lớp đã kết thúc nên không xếp buổi bù được.")
            week = [item for item in sessions.values() if item.teaching_week == cancelled.teaching_week]
            if week:
                # Các buổi bù tạo trước migration chỉ có thể đối chiếu theo khung giờ hiện tại.
                legacy = next((item for item in week if item.makeup_for_session_id is None
                               and item.starts_at == target.starts_at and item.ends_at == target.ends_at), None)
                if legacy is not None:
                    return self._makeup_response(legacy)
                raise ScheduleChangeConflictError("Bài của buổi này đã có buổi bù trong lịch.")

            if target.starts_at <= now:
                raise ScheduleChangeConflictError("Chọn một ca dạy chưa bắt đầu.")
            if beyond_horizon(request.target_date, now):
                raise InvalidScheduleChangeError(HORIZON_MESSAGE)
            if self.repository.has_overlap(target.starts_at, target.ends_at, []):
                raise ScheduleChangeConflictError("Khung giờ này đã có buổi dạy khác.")

            makeup = ClassSession(
                class_id=cancelled.class_id, teaching_week=cancelled.teaching_week, topic=cancelled.topic,
                has_algebra=cancelled.has_algebra, has_geometry=cancelled.has_geometry, is_review=cancelled.is_review,
                starts_at=target.starts_at, ends_at=target.ends_at, status="scheduled",
                makeup_for_session_id=cancelled.id, makeup_requested_at=target.starts_at,
            )
            self.repository.add_session(makeup)
            sessions[makeup.id] = makeup
            # Em đã đổi buổi nghỉ sang lớp khác vẫn học bài tuần đó ở lớp kia: lượt đổi đi theo buổi bù,
            # để em không bị xếp cả hai ca và chỉ có tên ở một sổ điểm danh.
            self.repository.move_transfers_from(cancelled.id, makeup.id)
            # Giữ đúng thứ tự bài như khi dời buổi: buổi bù muộn hơn bài sau thì các bài chưa dạy đổi khung cho nhau.
            apply_schedule_change(self.repository, sessions, {makeup.id: target}, now)
            bind_makeup_homework(self.repository.db, cancelled.id, makeup, now)
            recipients = assignments(self.repository.db, [makeup.id], now)
            schedule_notice(self.repository.db, recipients[makeup.id], "Có buổi học bù",
                            f"Buổi bù bắt đầu lúc {makeup.starts_at:%H:%M ngày %d/%m}.", makeup.starts_at)
            return self._makeup_response(makeup)

    @staticmethod
    def _makeup_response(session: ClassSession) -> MakeupSessionResponse:
        return MakeupSessionResponse(session_id=session.id, starts_at=session.starts_at, ends_at=session.ends_at)


def require_own(repository, class_id: int) -> None:
    """Trợ giảng chỉ điều chỉnh lớp mình phụ trách; lớp khác coi như không tìm thấy để không lộ dữ liệu."""
    if not repository.owns_class(class_id):
        raise SessionNotFoundError("Không tìm thấy buổi dạy.")


def scheduled_session(sessions: dict[int, ClassSession], session_id: int) -> ClassSession:
    session = sessions.get(session_id)
    if session is None or session.status != "scheduled":
        raise SessionNotFoundError("Buổi dạy không còn trong lịch.")
    return session


def matches_time(session: ClassSession, expected: SessionTime) -> bool:
    return session.starts_at == expected.starts_at and session.ends_at == expected.ends_at


def require_adjustable(
    repository: ScheduleAdjustmentRepository, session: ClassSession, expected: SessionTime, now: datetime
) -> None:
    if not matches_time(session, expected):
        raise SessionTimeChangedError()
    require_upcoming(repository, session, now)


TAUGHT_MESSAGE = "Buổi đã có học sinh có mặt, ghi chú hoặc điểm nên không dời hay cho nghỉ được."


def require_untaught(
    repository: ScheduleAdjustmentRepository, session: ClassSession, expected: SessionTime, now: datetime
) -> bool:
    """Dời hoặc cho nghỉ: buổi đã tới giờ, kể cả đã kết thúc, vẫn đổi được nếu thực tế chưa dạy.

    Trả True khi buổi đã bắt đầu; khi đó người gọi phải bỏ vắng tự ghi của buổi.
    """
    if not matches_time(session, expected):
        raise SessionTimeChangedError()
    if session.starts_at > now:
        require_upcoming(repository, session, now)
        return False
    if repository.class_ended(session.class_id, now):
        raise ScheduleChangeConflictError("Lớp đã kết thúc nên không đổi lịch được.")
    if repository.has_lesson_records(session.id):
        raise ScheduleChangeConflictError(TAUGHT_MESSAGE)
    return True


def require_upcoming(repository: ScheduleAdjustmentRepository, session: ClassSession, now: datetime) -> None:
    if session.starts_at <= now or repository.has_attendance(session.id):
        raise ScheduleChangeConflictError("Buổi dạy đã bắt đầu hoặc đã có điểm danh.")


def apply_schedule_change(
    repository: ScheduleAdjustmentRepository,
    sessions: dict[int, ClassSession],
    requested_slots: dict[int, SessionTime],
    now: datetime,
    *, fixed: bool = False, released: set[int] = frozenset(),
) -> None:
    """`released`: buổi đã tới giờ nhưng chưa dạy, được dời ra tương lai cùng các buổi chưa diễn ra."""
    # Session IDs identify lesson content and are referenced by transfers and attendance.
    slots = dict(requested_slots)
    affected_classes = {sessions[session_id].class_id for session_id in requested_slots}
    lessons_by_class: dict[int, list[ClassSession]] = defaultdict(list)
    for session in sessions.values():
        # Buổi đã bắt đầu giữ nguyên giờ; chỉ xếp lại thứ tự các buổi chưa diễn ra.
        # Nhờ vậy buổi bù xếp sau một buổi đã dạy không chặn các lần dời về sau.
        if (session.class_id in affected_classes and session.teaching_week is not None
                and (session.starts_at > now or session.id in released)):
            lessons_by_class[session.class_id].append(session)

    def slot_kind(lesson: ClassSession) -> str | None:
        requested = requested_slots.get(lesson.id)
        if requested is None or matches_time(lesson, requested) or (fixed and lesson.schedule_kind in ("single", "exception")):
            return lesson.schedule_kind
        return "weekly" if fixed else "exception"

    # Fixed or one-off belongs to the time slot, so it follows the slot when lessons are put back in order.
    kinds = {session_id: slot_kind(sessions[session_id]) for session_id in requested_slots}
    for lessons in lessons_by_class.values():
        lessons.sort(key=lambda lesson: (lesson.teaching_week, lesson.starts_at, lesson.id))
        ordered_slots = sorted(
            ((slots.get(lesson.id) or SessionTime(starts_at=lesson.starts_at, ends_at=lesson.ends_at), slot_kind(lesson))
             for lesson in lessons),
            key=lambda item: (item[0].starts_at, item[0].ends_at),
        )
        for lesson, (slot, kind) in zip(lessons, ordered_slots, strict=True):
            slots[lesson.id], kinds[lesson.id] = slot, kind

    changed = [session_id for session_id, slot in slots.items() if not matches_time(sessions[session_id], slot)]
    for session_id in changed:
        if session_id not in released:
            require_upcoming(repository, sessions[session_id], now)
        if slots[session_id].starts_at <= now:
            raise ScheduleChangeConflictError("Lịch mới ảnh hưởng đến buổi dạy đã bắt đầu.")

    schedule_changes(repository.db, {sid: (sessions[sid].starts_at, slots[sid].starts_at) for sid in changed}, now)
    for session_id in changed:
        sessions[session_id].schedule_kind = kinds[session_id]
        sessions[session_id].starts_at = slots[session_id].starts_at
        sessions[session_id].ends_at = slots[session_id].ends_at
    if changed:
        ShiftService(ShiftRepository(repository.db)).reconfirm_moved(changed, now)
        repository.require_transfer_confirmation(changed)
        refresh_lesson_deadlines(repository.db, changed, now)
    for class_id in affected_classes:
        last_day = max(slot.starts_at for session_id, slot in slots.items() if sessions[session_id].class_id == class_id)
        repository.extend_class_end(class_id, last_day.date())
