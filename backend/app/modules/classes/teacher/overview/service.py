from collections import defaultdict
from hashlib import sha256
import json
import unicodedata
from collections.abc import Callable
from datetime import date, datetime, time, timedelta

from app.core import clock
from app.models.classroom import Class
from app.modules.exams.homework import (
    attach_new_lessons,
    reassign_homework,
    refresh_lesson_deadlines,
)
from app.modules.sessions.teacher.service import HORIZON_MESSAGE, TEACHING_HOURS, beyond_horizon

from .exceptions import ClassConflict, ClassNotFound, InvalidSchedule
from .repository import ClassOverviewRepository


def clean_title(text: str) -> str:
    """Tên lớp dán từ Zalo hay Excel có thể kèm ký tự ẩn (zero-width, BOM, đổi chiều chữ).

    Bỏ các ký tự đó, chuẩn hóa dấu tiếng Việt về NFC và gộp khoảng trắng, để hai tên nhìn giống nhau là một tên.
    """
    text = unicodedata.normalize("NFC", text)
    visible = "".join(char for char in text if char.isspace() or unicodedata.category(char) not in ("Cc", "Cf"))
    return " ".join(visible.split())
from .schemas import (
    AddSessions,
    AddSessionsResult,
    InsertLesson,
    SlotOption,
    ClassOverview,
    CreateClass,
    EndClassRequest,
    EndClassResult,
    RestoreClassResult,
    UpdateClass,
    WeeklySchedule,
)


def generate_times(data: WeeklySchedule):
    first, last = data.first_date, data.last_date
    if last and last < first:
        raise InvalidSchedule("Ngày kết thúc phải từ ngày học đầu tiên trở đi.")
    weekday = (first.weekday() + 1) % 7
    slots = {(slot.weekday, slot.shift) for slot in data.weekly_slots}
    if len(slots) != len(data.weekly_slots):
        raise InvalidSchedule("Có hai lịch học trùng thứ và ca.")
    if not any(day == weekday for day, _ in slots):
        raise InvalidSchedule("Ngày học đầu tiên phải khớp một thứ đã chọn.")
    times = []
    for day, shift in slots:
        offset = (day - weekday) % 7
        if offset > (date.max - first).days:
            raise InvalidSchedule("Ngày học vượt giới hạn lịch.")
        start = first + timedelta(days=offset)
        if last and start > last:
            raise InvalidSchedule("Khoảng ngày chưa bao gồm đủ các lịch đã chọn.")
        count = (last - start).days // 7 + 1 if last else 1
        if len(times) + count > 1000:
            raise InvalidSchedule("Tối đa 1.000 buổi mỗi lần tạo. Hãy chọn ngày kết thúc sớm hơn.")
        begin, end = TEACHING_HOURS[shift]
        for index in range(count):
            day_date = start + timedelta(weeks=index)
            times.append((datetime.combine(day_date, begin), datetime.combine(day_date, end)))
    return sorted(times)


def describe(classroom, sessions, students, now):
    if classroom.ends_at and classroom.ends_at <= now:
        status = "ended"
    elif any(row.starts_at <= now < row.ends_at for row in sessions):
        status = "live"
    elif classroom.starts_at > now or (sessions and sessions[0].starts_at > now):
        status = "upcoming"
    else:
        status = "active"
    remaining = [row for row in sessions if row.ends_at > now]
    slots = sorted({(row.starts_at.weekday(), row.starts_at.time(), row.ends_at.time())
                    for row in remaining or sessions})
    days = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"]
    return ClassOverview(
        id=classroom.id, name=classroom.name, grade=classroom.grade, capacity=classroom.default_capacity,
        students=students, lessons=len(sessions), status=status,
        schedule=[f"{days[day]} · {start:%H:%M}–{end:%H:%M}" for day, start, end in slots],
        first_date=sessions[0].starts_at.date() if sessions else None,
    )


EMPTY_TOPIC = "Chưa cập nhật nội dung"


def grade_content(repo, grade, weeks, now, preferred=None, *, save=True):
    # Read the original week before renumbering. An explicit topic in the edited
    # class wins over legacy differences, a blank never erases another class's title.
    sources = defaultdict(list)
    peers = repo.grade_lessons(grade, weeks, now)
    for lesson, name in peers:
        if lesson.topic.strip() not in ("", EMPTY_TOPIC):
            sources[lesson.teaching_week].append((lesson, name))
    result = {}
    for week, entries in sources.items():
        local = [item for item in entries if item[0].class_id == preferred]
        candidates = local or entries
        live = [item for item in candidates if item[0].status == "scheduled"]
        candidates = live or candidates
        if len({r.topic.strip() for r, _ in candidates}) > 1:
            names = ", ".join(sorted({name for _, name in candidates}))
            raise ClassConflict(f"Tuần {week} có tên bài khác nhau ở {names}. Hãy sửa tên bài trước.")
        lesson = candidates[0][0]
        result[week] = (lesson.topic.strip(), lesson.has_algebra, lesson.has_geometry, lesson.is_review)
    if save and preferred:
        for lesson, _ in peers:
            if lesson.class_id != preferred and lesson.teaching_week in result:
                lesson.topic = result[lesson.teaching_week][0]
    return result


def apply_content(lessons, content):
    for lesson in lessons:
        lesson.topic, lesson.has_algebra, lesson.has_geometry, lesson.is_review = content.get(
            lesson.teaching_week, (EMPTY_TOPIC, False, False, False))


class ClassOverviewService:
    def __init__(self, repository: ClassOverviewRepository):
        self.repo = repository

    def list_classes(self, assistant=None):
        now = clock.center_local_now()
        counts = self.repo.counts(now)
        sessions = defaultdict(list)
        for row in self.repo.sessions():
            sessions[row.class_id].append(row)
        items = [describe(c, sessions[c.id], counts.get(c.id, 0), now) for c in self.repo.classes()
                 if assistant is None or c.assistant_id == assistant]
        # Lớp đang học lên đầu, lớp đã kết thúc xuống cuối.
        return sorted(items, key=lambda item: {"live": 0, "ended": 2}.get(item.status, 1))

    @staticmethod
    def _name_taken(classes, grade, title, now, exclude_id=None):
        key = clean_title(title).casefold()
        return any(group.id != exclude_id and group.grade == grade and clean_title(group.name).casefold() == key
                   and (group.ends_at is None or group.ends_at > now) for group in classes)

    def update(self, class_id: int, data: UpdateClass):
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            # Cùng khóa giáo viên như khi tạo lớp: hai lần đặt tên trùng chạy song song không cùng lọt qua kiểm tra.
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            # Khóa dòng lớp rồi mới đếm sĩ số: lượt xếp học sinh khóa học sinh rồi khóa lớp, nên phải chờ lượt này xong.
            classroom = self.repo.lock_class(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            now = clock.center_local_now()
            if classroom.ends_at is not None and classroom.ends_at <= now:
                raise ClassConflict("Lớp đã kết thúc, không sửa được.")
            title = clean_title(data.title)
            if not title:
                raise InvalidSchedule("Nhập tên lớp.")
            stored = " ".join(classroom.name.split())
            reassign = data.assistant_id is not None and data.assistant_id != classroom.assistant_id
            regrade = data.grade is not None and data.grade != classroom.grade
            if stored == title and classroom.default_capacity == data.capacity and not reassign and not regrade:
                return  # Gửi lại đúng thay đổi đã lưu.
            if (stored != " ".join(data.previous_title.split()) or classroom.default_capacity != data.previous_capacity
                    or regrade and data.previous_grade != classroom.grade):
                raise ClassConflict("Lớp vừa được sửa ở nơi khác. Tải lại trang để xem bản mới trước khi sửa tiếp.")
            grade = data.grade if regrade else classroom.grade
            if self._name_taken(self.repo.classes(), grade, title, now, exclude_id=classroom.id):
                raise ClassConflict("Tên lớp này đã có trong khối.")
            if regrade:
                self._regrade(classroom, grade, now)
            current = self.repo.active_count(classroom.id, now)
            if data.capacity < current:
                raise ClassConflict(f"Lớp đang có {current} học sinh; sĩ số tối đa không được nhỏ hơn số này.")
            if reassign:
                if "previous_assistant_id" not in data.model_fields_set or data.previous_assistant_id != classroom.assistant_id:
                    raise ClassConflict("Phân công đã thay đổi. Mở lại Cài đặt lớp để kiểm tra.")
                if data.assistant_id not in self.repo.active_assistants():
                    raise ClassConflict("Trợ giảng không còn hoạt động.")
            classroom.name = title
            classroom.default_capacity = data.capacity
            if reassign:
                self.repo.assign_assistant(classroom, data.assistant_id, now)

    def _end_snapshot(self, group, sessions, now):
        if not group:
            raise ClassNotFound("Không tìm thấy lớp học.")
        if group.ends_at is not None and group.ends_at <= now:
            raise ClassConflict("Lớp đã kết thúc. Hãy tải lại danh sách lớp.")
        if any(s.starts_at <= now < s.ends_at for s in sessions):
            raise ClassConflict("Lớp đang có buổi học diễn ra. Chờ buổi học xong rồi kết thúc lớp.")
        roster = self.repo.end_roster(group.id, now)
        if any(r.starts_at > now or r.grade != group.grade or r.withdrawn_at for r in roster):
            raise ClassConflict("Có ghi danh chưa bắt đầu, khác khối hoặc đã nghỉ. Hãy kiểm tra danh sách lớp.")
        if len({r.student_id for r in roster}) != len(roster):
            raise ClassConflict("Có học sinh được ghi danh trùng trong lớp.")
        targets = self.repo.transfers.list_target_classes(group.id, group.grade, now)
        targets = [t for t in targets if t.starts_at <= now]
        counts = self.repo.reserved_counts([t.id for t in targets], now)
        choices = [dict(id=t.id, name=t.name, students=counts.get(t.id, 0), capacity=t.default_capacity)
                   for t in targets]
        upcoming = [(r.id, r.starts_at, r.ends_at) for r in sessions if r.starts_at > now]
        state = (group.id, group.name, group.grade, group.ends_at, roster, upcoming, choices)
        return dict(name=group.name, grade=group.grade, upcoming=len(upcoming), targets=choices,
                    students=[dict(id=r.student_id, name=r.full_name) for r in roster],
                    revision=sha256(repr(state).encode()).hexdigest())

    def preview_end(self, class_id):
        with self.repo.transaction():
            return self._end_snapshot(*self.repo.end_preview_rows(class_id), clock.center_local_now())

    def _validate_end(self, group, sessions, students, request, now):
        snapshot = self._end_snapshot(group, sessions, now)
        ids = {s.user_id for s in students}
        if (len(request.decisions) != len(ids) or {d.id for d in request.decisions} != ids
                or ids != {r["id"] for r in snapshot["students"]}):
            raise ClassConflict("Danh sách học sinh đã thay đổi. Hãy mở lại hộp Kết thúc lớp.")
        targets = {t["id"]: t for t in snapshot["targets"]}
        groups = defaultdict(list)
        for decision in request.decisions:
            if (decision.outcome == "transfer") != (decision.target is not None):
                raise InvalidSchedule("Kiểm tra lại lớp nhận học sinh.")
            if decision.target:
                if decision.target not in targets:
                    raise ClassConflict("Lớp nhận phải đang mở, cùng khối và khác lớp đang kết thúc.")
                groups[decision.target].append(decision.id)
        for cid, members in groups.items():
            target = targets[cid]
            free = target["capacity"] - target["students"]
            if len(members) > free:
                raise ClassConflict(f"Lớp {target['name']} chỉ còn {max(0, free)} chỗ. Hãy chọn lại lớp nhận.")
        if request.revision != snapshot["revision"]:
            raise ClassConflict("Lịch, danh sách hoặc sĩ số lớp đã thay đổi. Hãy mở lại hộp Kết thúc lớp.")
        if ids and self.repo.other_active_enrollment(ids, group.id, now):
            raise ClassConflict("Có học sinh đang ghi danh ở lớp khác. Kiểm tra lại trước khi kết thúc.")
        return groups

    def end(self, class_id: int, request: EndClassRequest | None = None) -> EndClassResult:
        teachers = self.repo.teacher_ids()
        student_ids = self.repo.enrolled_ids(class_id, clock.center_local_now())
        signature = sha256(request.model_dump_json().encode()).hexdigest() if request else None
        target_ids = {d.target for d in request.decisions if d.target} if request else set()
        with self.repo.transaction():
            # Match attendance, permanent transfers and timetable writes. Read capacity only after locks.
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            students = self.repo.lock_students(student_ids)
            classrooms = {cid: self.repo.lock_class(cid) for cid in sorted({class_id} | target_ids)}
            classroom = classrooms[class_id]
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            sessions = self.repo.lock_scheduled_sessions(class_id)
            now = clock.center_local_now()
            if classroom.ends_at is not None and classroom.ends_at <= now:
                if request and classroom.end_signature != signature:
                    raise ClassConflict("Lớp đã kết thúc theo phương án khác. Hãy tải lại danh sách lớp.")
                return EndClassResult(cancelled_sessions=0, released_students=0, returned_transfers=0)
            if any(row.starts_at <= now < row.ends_at for row in sessions):
                raise ClassConflict("Lớp đang có buổi học diễn ra. Chờ buổi học xong rồi kết thúc lớp.")
            if students and request is None:
                raise ClassConflict("Hãy mở lại Kết thúc lớp và chọn phương án cho học sinh.")
            groups = self._validate_end(classroom, sessions, students, request, now) if request else {}
            upcoming = [row for row in sessions if row.starts_at > now]
            if any(r.attendance_closed_at for r in upcoming) or self.repo.recorded_lessons([r.id for r in upcoming]):
                raise ClassConflict("Có buổi sắp tới đã được điểm danh hoặc ghi dữ liệu. Kiểm tra lại trước khi kết thúc lớp.")
            effective_at = now.replace(microsecond=0)
            outcomes = {d.id: d.outcome for d in request.decisions} if request else {}
            if not self._release(class_id, students, effective_at, now, outcomes):
                raise ClassConflict("Danh sách lớp vừa thay đổi. Hãy thử lại.")
            for row in upcoming:
                row.status = "cancelled"
            returned = self.repo.adjustments.release_transfers_into([row.id for row in upcoming], now)
            self.repo.transfers.supersede_group(sorted(student_ids), now)
            classroom.end_snapshot = json.dumps(dict(
                ends_at=classroom.ends_at.isoformat() if classroom.ends_at else None,
                ended_at=effective_at.isoformat(), sessions=[row.id for row in upcoming],
                students={str(s.user_id): dict(exit=outcomes.get(s.user_id),
                                               target=next((cid for cid, m in groups.items() if s.user_id in m), None))
                          for s in students}))
            classroom.ends_at = effective_at
            if request:
                classroom.end_reason = request.reason
                classroom.end_signature = signature
            self.repo.db.flush()
            self.repo.move_at_close(groups, classroom.grade, effective_at)
            moved = [uid for members in groups.values() for uid in members]
            reassign_homework(self.repo.db, sorted(student_ids - set(moved)), None, now)
            reassign_homework(self.repo.db, moved, classroom.grade, now)
            refresh_lesson_deadlines(self.repo.db, [row.id for row in upcoming], now)
            if request:
                self.repo.notify_end(classroom, classrooms, request.decisions, now)
            return EndClassResult(cancelled_sessions=len(upcoming), released_students=len(students),
                                  returned_transfers=returned)

    def _regrade(self, classroom, grade, now):
        """Lát 4.2: chỉ đổi khối khi lớp chưa từng có học sinh, chưa có buổi bắt đầu và chưa ghi dữ liệu gì.
        Lớp đã có học sinh thì điểm, lịch sử và hồ sơ các em gắn với khối cũ: tạo lớp mới thay vì đổi khối."""
        sessions = self.repo.lock_scheduled_sessions(classroom.id)
        ids = [row.id for row in sessions]
        if (self.repo.ever_enrolled(classroom.id) or any(row.starts_at <= now for row in sessions)
                or self.repo.recorded_lessons(ids) or self.repo.has_transfers(ids)):
            raise ClassConflict("Chỉ đổi khối được khi lớp chưa có học sinh và chưa học buổi nào. Hãy tạo lớp mới đúng khối.")
        numbered = [row for row in sessions if row.teaching_week is not None]
        content = grade_content(self.repo, grade, sorted({row.teaching_week for row in numbered}), now)
        apply_content(numbered, content)
        classroom.grade = grade

    def restore(self, class_id: int) -> RestoreClassResult:
        """Lát 4.3: mở lại lớp kết thúc nhầm. Chỉ khôi phục khi không làm mất dữ liệu phát sinh sau đó."""
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            peek = self.repo.db.get(Class, class_id)
            snapshot = json.loads(peek.end_snapshot) if peek and peek.end_snapshot else None
        if peek is None:
            raise ClassNotFound("Không tìm thấy lớp học.")
        none = RestoreClassResult(restored_sessions=0, skipped_sessions=0, returned_students=0)
        student_ids = sorted(int(uid) for uid in (snapshot or {}).get("students", {}))
        targets = {v["target"] for v in (snapshot or {}).get("students", {}).values() if v["target"]}
        with self.repo.transaction():
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            students = {s.user_id: s for s in self.repo.lock_students(student_ids)}
            classrooms = {cid: self.repo.lock_class(cid) for cid in sorted({class_id} | targets)}
            classroom = classrooms[class_id]
            now = clock.center_local_now()
            if classroom.ends_at is None or classroom.ends_at > now:
                return none  # Đã mở lại (gửi lại yêu cầu) hoặc lớp chưa kết thúc.
            if not classroom.end_snapshot:
                raise ClassConflict("Lớp này kết thúc trước khi có chức năng khôi phục hoặc tự hết hạn theo ngày. Hãy tạo lớp mới.")
            snapshot = json.loads(classroom.end_snapshot)
            ended_at = datetime.fromisoformat(snapshot["ended_at"])
            planned = datetime.fromisoformat(snapshot["ends_at"]) if snapshot["ends_at"] else None
            plan = {int(uid): v for uid, v in snapshot["students"].items()}
            if set(plan) != set(students):
                raise ClassConflict("Không tìm thấy đủ học sinh của lớp. Hãy kiểm tra danh sách học sinh.")
            # Học sinh: chưa vào lớp nào khác, trừ lớp được chuyển sang lúc kết thúc mà chưa học buổi nào.
            problems, drop = [], []
            for row in self.repo.open_enrollments_of(list(plan), now):
                moved = plan[row.student_id]["target"]
                if (row.class_id == moved and row.starts_at == ended_at
                        and not self.repo.attended_in(row.student_id, moved, ended_at)):
                    drop.append(row)
                else:
                    problems.append(row.student_id)
            for uid, student in students.items():
                if student.withdrawn_at is not None or student.grade != classroom.grade:
                    problems.append(uid)
            problems += self.repo.inactive_ids(list(students))
            if problems:
                names = self.repo.student_names(sorted(set(problems)))
                raise ClassConflict("Không khôi phục được vì đã có thay đổi sau khi kết thúc lớp: "
                                    + ", ".join(names) + " đã vào lớp khác, nghỉ học, bị khóa tài khoản hoặc đổi khối.")
            sessions = [r for r in self.repo.lock_sessions(snapshot["sessions"])
                        if r.class_id == class_id and r.status == "cancelled"]
            upcoming = sorted((r for r in sessions if r.starts_at > now), key=lambda r: (r.starts_at, r.id))
            if upcoming:
                self._require_free([(r.starts_at, r.ends_at) for r in upcoming])
            if planned is None or planned > now:
                new_end = planned
            elif upcoming:
                new_end = max(r.ends_at for r in upcoming)
            else:
                raise ClassConflict("Lớp đã qua ngày kết thúc dự kiến và không còn buổi nào để học. Hãy tạo lớp mới.")
            enrollments = self.repo.closed_enrollments(class_id, list(plan), ended_at)
            if {row.student_id for row in enrollments} != set(plan):
                raise ClassConflict("Danh sách lớp đã thay đổi sau khi kết thúc. Hãy kiểm tra danh sách học sinh.")
            for row in drop:
                self.repo.db.delete(row)
            for row in enrollments:
                row.ends_at, row.exit_kind = None, None
            for student in students.values():
                student.enrollment_version += 1
            for row in upcoming:
                row.status = "scheduled"
            classroom.ends_at, classroom.end_reason = new_end, None
            classroom.end_signature, classroom.end_snapshot = None, None
            self.repo.db.flush()
            reassign_homework(self.repo.db, sorted(plan), classroom.grade, now)
            refresh_lesson_deadlines(self.repo.db, [row.id for row in upcoming], now)
            if plan:
                self.repo.notify_restore(classroom, plan, now)
            return RestoreClassResult(restored_sessions=len(upcoming), skipped_sessions=len(sessions) - len(upcoming),
                                      returned_students=len(plan))

    def _release(self, class_id, students, ended_at, now, outcomes=None) -> bool:
        enrollments = self.repo.lock_open_enrollments(class_id, now)
        if {row.student_id for row in enrollments} != {student.user_id for student in students}:
            return False  # Có em vào hoặc rời lớp giữa lúc đọc danh sách và lúc khóa.
        for row in enrollments:
            row.ends_at = max(row.starts_at, ended_at)
            if outcomes:
                row.exit_kind = outcomes[row.student_id]
        for student in students:
            student.enrollment_version += 1
        return True

    def release_expired(self, *, on_committed: Callable[[], None] | None = None) -> int:
        """Lớp tự hết hạn theo ngày: trả học sinh về Chưa xếp lớp. Chạy lặp lại vô hại, trả số lớp đã xử lý.

        Lượt đổi buổi còn lại được giữ, vì em vẫn cần học nốt buổi đã đổi sang lớp khác.
        """
        released = 0
        for class_id in self.repo.expired_class_ids(clock.center_local_now()):
            student_ids = self.repo.enrolled_ids(class_id, clock.center_local_now())
            with self.repo.transaction():
                students = self.repo.lock_students(student_ids)
                classroom = self.repo.lock_class(class_id)
                sessions = self.repo.lock_scheduled_sessions(class_id)
                now = clock.center_local_now()
                if any(row.ends_at > now for row in sessions):
                    continue
                # Buổi cuối có thể đã dời ra sau ngày kết thúc; em vẫn thuộc lớp tới hết buổi đó.
                ended_at = max([classroom.ends_at, *(row.ends_at for row in sessions)])
                if not students or not self._release(class_id, students, ended_at, now):
                    continue
            released += 1
            if on_committed is not None:
                on_committed()
        return released

    def _require_free(self, times):
        occupied = self.repo.sessions(times[0][0], times[-1][1])
        index = 0
        for start, end in times:
            while index < len(occupied) and occupied[index].ends_at <= start:
                index += 1
            if index < len(occupied) and occupied[index].starts_at < end:
                raise ClassConflict(f"Trùng lịch dạy ngày {start:%d/%m/%Y} lúc {start:%H:%M}.")

    @staticmethod
    def _slot(day, shift, now):
        start, end = (datetime.combine(day, t) for t in TEACHING_HOURS[shift])
        if start <= now:
            raise InvalidSchedule("Ca này đã bắt đầu. Hãy chọn ca khác.")
        return start, end

    @staticmethod
    def _position(rows, start):
        # A cancelled lesson and its makeup occupy one number. Use the live date
        # if a makeup exists, otherwise reserve the cancelled lesson's number.
        dates = {}
        for row in rows:
            week = row.teaching_week
            if row.status == "scheduled" or week not in dates:
                dates[week] = row.starts_at
        week = 1 + max((n for n, day in dates.items() if day < start), default=0)
        return week, any(n >= week for n in dates)

    def slot_options(self, day, shift):
        now = clock.center_local_now()
        start, end = self._slot(day, shift, now)
        with self.repo.transaction():
            self._require_free([(start, end)])
            groups = defaultdict(list)
            for row in self.repo.numbered_sessions():
                groups[row.class_id].append(row)
            result = []
            for classroom in self.repo.classes():
                if classroom.starts_at > start or (classroom.ends_at and classroom.ends_at <= now):
                    continue
                week, later = self._position(groups[classroom.id], start)
                result.append(SlotOption(id=classroom.id, name=classroom.name, grade=classroom.grade,
                                         week=week, shifts_later=later))
            return result

    def insert_lesson(self, class_id: int, data: InsertLesson):
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            classroom = self.repo.lock_class(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            request_id = str(data.request_id)
            # Gửi lại sau khi buổi đã bị dời hay cho nghỉ thì ca cũ trống, chỉ mã yêu cầu mới nhận ra lần trước đã lưu.
            if done := self.repo.created_by_request(class_id, request_id):
                return AddSessionsResult(added_sessions=done)
            rows = self.repo.numbered_sessions(class_id)
            now = clock.center_local_now()
            start, end = self._slot(data.day, data.shift, now)
            if beyond_horizon(data.day, now):
                raise InvalidSchedule(HORIZON_MESSAGE)
            if classroom.starts_at > start or (classroom.ends_at and classroom.ends_at <= now):
                raise ClassConflict("Lớp không còn mở cho ca này.")
            if any(r.status == "scheduled" and (r.starts_at, r.ends_at) == (start, end) for r in rows):
                return AddSessionsResult(added_sessions=0)
            week, later = self._position(rows, start)
            if (week, later) != (data.expected_week, data.shifts_later):
                raise ClassConflict("Thứ tự buổi đã thay đổi. Hãy mở lại ô lịch.")
            self._require_free([(start, end)])
            shifted = [r for r in rows if r.teaching_week >= week]
            if any(r.attendance_closed_at for r in shifted):
                raise ClassConflict("Không thể đổi số buổi đã chốt điểm danh.")
            if self.repo.has_transfers([r.id for r in shifted]):
                raise ClassConflict("Có học sinh chuyển buổi giữa các lớp ở phần lịch sẽ đổi số. Kiểm tra chuyển buổi trước khi thêm.")
            if any(r.starts_at <= now and r.status == "scheduled" for r in shifted):
                raise ClassConflict("Không thể đổi số buổi đã bắt đầu.")
            if self.repo.recorded_lessons([r.id for r in shifted]):
                raise ClassConflict("Có buổi đã ghi điểm danh, ghi chú, xác nhận công hoặc gắn phiếu điểm.")
            weeks = {week} | {r.teaching_week + 1 for r in shifted}
            if any(r.teaching_week not in weeks and r.topic.strip() not in ("", EMPTY_TOPIC) for r in shifted):
                raise ClassConflict("Lịch bị khuyết số tuần. Hãy kiểm tra trước khi chèn buổi.")
            content = grade_content(self.repo, classroom.grade, weeks, now, class_id)
            for row in shifted:
                row.teaching_week += 1
            lesson, = self.repo.add_sessions(class_id, [(start, end)], week, kind='single', request_id=request_id)
            apply_content([lesson, *shifted], content)
            self._finish_addition(classroom, end, now)
            body = f"Lớp {classroom.name} thêm Tuần {week} vào ngày {start:%d/%m/%Y}, {start:%H:%M} – {end:%H:%M}."
            if later:
                body += " Số thứ tự các buổi sau tăng thêm 1. Ngày giờ vẫn giữ nguyên."
            self.repo.notify_inserted_lesson(lesson, classroom.grade, body, now)
            return AddSessionsResult(added_sessions=1)

    def add_sessions(self, class_id: int, data: AddSessions) -> AddSessionsResult:
        """Nối thêm buổi vào cuối lịch của lớp. Ngày kết thúc lớp lùi theo nếu buổi mới ra sau ngày đó."""
        times = generate_times(data)
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            # Cùng thứ tự khóa với kết thúc lớp và dời buổi: giáo viên, lớp, rồi buổi học.
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            classroom = self.repo.lock_class(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            request_id = str(data.request_id)
            if done := self.repo.created_by_request(class_id, request_id):
                return AddSessionsResult(added_sessions=done)
            scheduled = self.repo.lock_scheduled_sessions(class_id)
            now = clock.center_local_now()
            if classroom.ends_at is not None and classroom.ends_at <= now:
                raise ClassConflict("Lớp đã kết thúc, không thêm buổi được.")
            if set(times) <= {(row.starts_at, row.ends_at) for row in scheduled}:
                return AddSessionsResult(added_sessions=0)  # Gửi lại đúng yêu cầu đã lưu.
            if times[0][0] <= now:
                raise InvalidSchedule("Buổi đầu tiên phải bắt đầu sau thời điểm hiện tại.")
            if beyond_horizon(times[-1][0].date(), now):
                raise InvalidSchedule(HORIZON_MESSAGE)
            # Số buổi tăng theo thời gian nên buổi mới phải nằm sau buổi cuối đang có.
            last = max((row.ends_at for row in scheduled), default=None)
            if last is not None and times[0][0] < last:
                raise InvalidSchedule(f"Buổi mới phải sau buổi cuối của lớp ({last:%d/%m/%Y}).")
            self._require_free(times)
            first = self.repo.last_teaching_week(class_id) + 1
            content = grade_content(self.repo, classroom.grade, range(first, first + len(times)), now)
            apply_content(self.repo.add_sessions(class_id, times, first, request_id=request_id), content)
            self._finish_addition(classroom, times[-1][1], now)
            return AddSessionsResult(added_sessions=len(times))

    def _finish_addition(self, classroom, end, now):
        closes_at = datetime.combine(end.date(), time(23, 59, 59))
        if classroom.ends_at is not None and classroom.ends_at < closes_at:
            classroom.ends_at = closes_at
        self.repo.db.flush()
        attach_new_lessons(self.repo.db, classroom, now)

    def create(self, data: CreateClass):
        times = generate_times(data)
        teachers = self.repo.teacher_ids()
        with self.repo.transaction():
            if not self.repo.lock_schedule(teachers):
                raise ClassConflict("Không xác định được giáo viên phụ trách lịch.")
            now = clock.center_local_now()
            if times[0][0] <= now:
                raise InvalidSchedule("Buổi đầu tiên phải bắt đầu sau thời điểm hiện tại.")
            if beyond_horizon(times[-1][0].date(), now):
                raise InvalidSchedule(HORIZON_MESSAGE)
            title = clean_title(data.title)
            if not title:
                raise InvalidSchedule("Nhập tên lớp.")
            if self._name_taken(self.repo.classes(), data.grade, title, now):
                raise ClassConflict("Tên lớp này đã có trong khối.")
            self._require_free(times)
            # Allow placement immediately, even before the first class session.
            staff = self.repo.active_assistants()
            if data.assistant_id not in staff:
                raise InvalidSchedule("Chọn một trợ giảng đang hoạt động.")
            classroom = Class(assistant_id=data.assistant_id, assigned_at=now,
                              name=title, grade=data.grade, default_capacity=data.capacity,
                              starts_at=now.replace(microsecond=0),
                              ends_at=datetime.combine(data.last_date, time(23, 59, 59)) if data.last_date else None)
            content = grade_content(self.repo, data.grade, range(1, len(times) + 1), now)
            apply_content(self.repo.insert(classroom, times), content)
            return classroom.id
