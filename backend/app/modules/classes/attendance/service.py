from collections import Counter, defaultdict
from datetime import datetime, timedelta
from unicodedata import normalize

from app.core import clock
from app.models.schedule import ClassSession, SessionAttendance
from app.modules.schedule.student.temporary_transfers.repository import TemporaryTransferRepository
from app.modules.sessions.schemas import TeachingSessionResponse

from .exceptions import AttendanceClassNotFoundError, AttendanceConflictError, AttendanceSessionNotFoundError
from .repository import TeacherAttendanceRepository
from .schemas import (
    AttendanceAdditionCandidate, AttendanceAdditionOrigin, AttendanceAdditionRequest, AttendanceClass, AttendanceClassTotals, AttendanceStatus, AttendanceStudent, AttendanceTransferOption, AttendanceTransferOptions,
    AttendanceTransferRequest, ClassAttendanceSchedule, SessionAttendanceResponse,
)


class TeacherAttendanceService:
    def __init__(self, repository: TeacherAttendanceRepository, transfers: TemporaryTransferRepository):
        self.repository = repository
        self.transfers = transfers

    def get_classes(self) -> list[AttendanceClass]:
        return [AttendanceClass.model_validate(classroom) for classroom in self.repository.get_classes()]

    def get_weekly_totals(self) -> list[AttendanceClassTotals]:
        now = clock.center_local_now()
        start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        counts = Counter(self._report_outcomes(now, start=start).values())
        return [AttendanceClassTotals(class_id=row.id, class_name=row.name,
                                      present=counts[row.id, True], absent=counts[row.id, False])
                for row in self.repository.get_classes()]

    def get_student_totals(self, student_id: int) -> tuple[int, int]:
        counts = Counter(present for _, present in self._report_outcomes(
            clock.center_local_now(), student_id=student_id,
        ).values())
        return counts[True], counts[False]

    def _report_outcomes(self, now: datetime, *, start: datetime | None = None, student_id: int | None = None):
        results = list(self.repository.get_report_results(now, start, student_id))
        for session, grade in self.repository.get_unclosed_report_sessions(now, start, student_id):
            results.extend(
                (session.id, session.class_id, grade, session.teaching_week, session.starts_at, row.student_id, False)
                for row in self._get_students(session, now, student_id=student_id) if row.absent
            )

        # Use one outcome per student and study week. A lesson without a week keeps its own outcome.
        outcomes = {}
        report_classes = {}
        for session_id, class_id, grade, week, starts_at, learner_id, present in sorted(
            results, key=lambda row: (row[4], row[0]),
        ):
            key = (learner_id, grade, week, None if week is not None else session_id)
            outcomes[key] = outcomes.get(key, False) or present
            if start is None or starts_at >= start:
                report_classes.setdefault(key, class_id)
        return {key: (class_id, outcomes[key]) for key, class_id in report_classes.items()}

    def get_class_schedule(self, class_id: int) -> ClassAttendanceSchedule:
        classroom = self.repository.get_class(class_id)
        if classroom is None:
            raise AttendanceClassNotFoundError("Không tìm thấy lớp học.")
        sessions = self.repository.get_class_sessions(class_id)
        now = clock.center_local_now()
        ongoing = next((session for session in reversed(sessions) if session.starts_at <= now < session.ends_at), None)
        latest = max(
            (session for session in sessions if session.ends_at <= now),
            key=lambda session: (session.ends_at, session.starts_at, session.id),
            default=None,
        )
        selected = ongoing or latest or (sessions[0] if sessions else None)
        return ClassAttendanceSchedule(
            default_session_id=selected.id if selected is not None else None,
            sessions=[
                TeachingSessionResponse(
                    id=session.id, class_name=classroom.name, grade=classroom.grade,
                    teaching_week=session.teaching_week, topic=session.topic,
                    starts_at=session.starts_at.replace(tzinfo=clock.CENTER_TZ),
                    ends_at=session.ends_at.replace(tzinfo=clock.CENTER_TZ),
                )
                for session in sessions
            ],
        )

    def _get_session(self, session_id: int, *, lock: bool = False) -> ClassSession:
        session = self.repository.get_session(session_id, lock=lock)
        if session is None:
            raise AttendanceSessionNotFoundError("Không tìm thấy buổi dạy.")
        return session

    @staticmethod
    def _require_open(session: ClassSession, now: datetime) -> None:
        if session.attendance_closed_at is not None or session.ends_at <= now:
            raise AttendanceConflictError("ATTENDANCE_CLOSED", "Buổi này đã kết thúc hoặc đã khóa chuyển buổi.")

    @staticmethod
    def _require_started(session: ClassSession, now: datetime) -> None:
        if session.starts_at > now:
            raise AttendanceConflictError("SESSION_NOT_STARTED", "Buổi học chưa bắt đầu.")

    def _get_students(self, session: ClassSession, now: datetime, *, student_id: int | None = None) -> list[AttendanceStudent]:
        session_id = session.id
        closed = session.attendance_closed_at is not None
        ended = now >= session.ends_at
        students: dict[int, AttendanceStudent] = {}
        assignments = self.repository.get_assignments(session_id, min(now, session.ends_at), student_id=student_id)
        additions = self.repository.get_roster_additions(session_id, student_id=student_id)
        recorded = self.repository.get_recorded_students(session_id, student_id=student_id)
        entries = self.repository.get_closed_roster_entries(session_id, student_id=student_id)
        destination_ids = {current_id for _, _, _, current_id in assignments if current_id != session_id}
        destinations = self.repository.get_session_labels(destination_ids) if destination_ids else {}
        for student_id, name, original_id, current_id in assignments:
            if current_id != session_id:
                assignment = "transferred_out"
            elif original_id != session_id:
                assignment = "transferred_in"
            else:
                assignment = "assigned"
            if student_id not in students or students[student_id].assignment == "transferred_out" or assignment == "transferred_in":
                students[student_id] = AttendanceStudent(
                    student_id=student_id, full_name=name, assignment=assignment, present=False,
                    destination=destinations.get(current_id),
                    destination_session_id=current_id if assignment == "transferred_out" else None,
                )

        previous_ids = {undo["session_id"] for _, _, _, _, undo in additions if undo}
        previous_labels = self.repository.get_session_labels(previous_ids) if previous_ids else {}
        for student_id, name, original_id, addition, undo in additions:
            students[student_id] = AttendanceStudent(
                student_id=student_id, full_name=name, assignment="assigned" if original_id == session_id else "transferred_in",
                present=False, can_mark_after_close=addition == "closed",
                removal_id=undo["id"] if undo else None,
                previous_session_label=previous_labels.get(undo["session_id"]) if undo else None,
            )

        for student_id, name in recorded:
            row = students.get(student_id)
            if row is not None and (closed or ended or row.assignment != "transferred_out"):
                row.present = True
                row.can_mark_after_close = closed or ended
            else:
                students[student_id] = AttendanceStudent(
                    student_id=student_id, full_name=name, assignment="assigned", present=True, can_mark_after_close=closed or ended,
                )
        for student_id, name, pending in entries:
            row = students.get(student_id)
            if row is None:
                students[student_id] = AttendanceStudent(student_id=student_id, full_name=name, assignment="assigned",
                                                        present=False, absent=not pending, can_mark_after_close=closed or ended)
            else:
                auto_absent = ended and not closed and row.assignment != "transferred_out"
                row.absent = (not pending or auto_absent) and not row.present
                row.can_mark_after_close = (closed or ended) and (not pending or row.assignment != "transferred_out")
        if closed:
            students = {key: row for key, row in students.items()
                        if row.can_mark_after_close or row.assignment == "transferred_out"}
        elif ended:
            for row in students.values():
                if row.assignment != "transferred_out" and not row.can_mark_after_close:
                    row.absent = not row.present
                    row.can_mark_after_close = True
        return sorted(students.values(), key=lambda row: (row.full_name.casefold(), row.student_id))

    def get_attendance(self, session_id: int) -> SessionAttendanceResponse:
        session = self._get_session(session_id)
        now = clock.center_local_now()
        students = self._get_students(session, now)
        student_notes = self.repository.get_student_notes(session_id)
        for row in students:
            row.note = student_notes.get(row.student_id)
        names = [normalize("NFC", " ".join(row.full_name.split())).casefold() for row in students]
        name_counts = Counter(names)
        duplicate_rows = [row for row, name in zip(students, names, strict=True) if name_counts[name] > 1]
        if duplicate_rows:
            birth_dates = self.repository.get_birth_dates([row.student_id for row in duplicate_rows])
            for row in duplicate_rows:
                row.date_of_birth = birth_dates.get(row.student_id)
        return SessionAttendanceResponse(
            session_id=session_id, can_mark=session.starts_at <= now,
            students=students,
            closed_at=session.attendance_closed_at or (session.ends_at if now >= session.ends_at else None),
            can_add=session.teaching_week is not None,
            note=session.attendance_note,
        )

    def save_note(self, session_id: int, note: str) -> None:
        with self.repository.transaction():
            session = self._get_session(session_id, lock=True)
            self._require_started(session, clock.center_local_now())
            session.attendance_note = note or None

    def save_student_note(self, session_id: int, student_id: int, note: str) -> None:
        with self.repository.transaction():
            student_exists = self.repository.lock_student(student_id)
            session = self._get_session(session_id, lock=True)
            now = clock.center_local_now()
            self._require_started(session, now)
            if not student_exists or not self._get_students(session, now, student_id=student_id):
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Học sinh không có trong danh sách điểm danh của buổi này.")
            self.repository.save_student_note(session_id, student_id, note)

    def _addition_grade_and_week(self, session: ClassSession) -> tuple[int, int]:
        if session.teaching_week is None:
            raise AttendanceConflictError("MISSING_TEACHING_WEEK", "Buổi này chưa có tuần dạy.")
        return self.repository.get_session_grade(session), session.teaching_week

    def get_addition_candidates(self, session_id: int) -> list[AttendanceAdditionCandidate]:
        session = self._get_session(session_id)
        grade, week = self._addition_grade_and_week(session)
        in_roster = {row.student_id for row in self._get_students(session, clock.center_local_now())
                     if row.assignment != "transferred_out" or row.can_mark_after_close}
        assignments = defaultdict(list)
        for student_id, original_id, current_id in self.repository.get_week_assignments(grade, week):
            assignments[student_id].append((original_id, current_id))
        labels = self.repository.get_session_labels({session_id for items in assignments.values() for item in items for session_id in item})
        attended = defaultdict(list)
        for student_id, lesson_id, starts_at, ends_at, class_name in self.repository.get_week_presences(grade, week):
            if lesson_id != session_id:
                attended[student_id].append(AttendanceTransferOption(
                    session_id=lesson_id, label=f"{class_name} · {starts_at:%d/%m %H:%M}", starts_at=starts_at, ends_at=ends_at,
                ))
        candidates = []
        for student_id, name in self.repository.get_grade_students(grade):
            if student_id in in_roster:
                continue
            candidates.append(AttendanceAdditionCandidate(
                student_id=student_id, full_name=name, attended_sessions=attended[student_id],
                origins=[AttendanceAdditionOrigin(
                    original_session_id=original_id, original_session_label=labels[original_id],
                    current_session_id=current_id, current_session_label=labels[current_id],
                ) for original_id, current_id in sorted(assignments[student_id])],
            ))
        return candidates

    def add_student(self, session_id: int, student_id: int, request: AttendanceAdditionRequest) -> None:
        with self.repository.transaction():
            self.repository.lock_student(student_id)
            self.transfers.lock_sessions([request.original_session_id, request.expected_current_session_id, session_id])
            session = self._get_session(session_id)
            grade, week = self._addition_grade_and_week(session)
            now = clock.center_local_now()
            started = session.starts_at <= now
            added = self.repository.get_roster_additions(session_id, student_id=student_id)
            if any(original_id == request.original_session_id for _, _, original_id, _, _ in added):
                return
            assignments = self.repository.get_week_assignments(grade, week, student_id=student_id)
            expected = (student_id, request.original_session_id, request.expected_current_session_id)
            if not started and (student_id, request.original_session_id, session_id) in assignments:
                return
            if expected not in assignments:
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Ca được xếp đã thay đổi. Tải lại danh sách học sinh.")
            if (any(current_id == session_id for _, _, current_id in assignments) or added
                    or self.repository.find_presence(session_id, student_id)
                    or self.repository.find_closed_roster_entry(session_id, student_id)):
                raise AttendanceConflictError("ALREADY_IN_ROSTER", "Học sinh đã có trong danh sách của buổi này.")
            attended_ids = {lesson_id for _, lesson_id, *_ in self.repository.get_week_presences(grade, week, student_id=student_id)}
            if not attended_ids.issubset(set(request.acknowledged_session_ids)):
                raise AttendanceConflictError("ATTENDED_WEEK", "Trạng thái Có mặt ở ca khác đã thay đổi. Chọn lại để xác nhận.")
            current = self._get_session(request.expected_current_session_id)
            self._finalize_if_ended(current, now)
            self._finalize_if_ended(session, now)
            addition = "closed" if session.attendance_closed_at is not None else "open"
            self.transfers.set_replacement(
                student_id, request.original_session_id, None if session_id == request.original_session_id else session_id,
                attendance_addition=addition if started else None,
                previous_session_id=current.id,
            )

    def remove_added_student(self, session_id: int, student_id: int, removal_id: str) -> None:
        with self.repository.transaction():
            self.repository.lock_student(student_id)
            additions = self.repository.get_roster_additions(session_id, student_id=student_id)
            if not additions:
                return
            matching = next(((original_id, undo) for _, _, original_id, _, undo in additions
                             if undo and undo["id"] == removal_id), None)
            if matching is None:
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Lượt thêm đã thay đổi. Tải lại danh sách để kiểm tra.")
            original_id, undo = matching
            previous_id = undo["session_id"]
            self.transfers.lock_sessions([session_id, original_id, previous_id])
            transfer = self.transfers.lock_transfer(student_id, original_id)
            if (transfer is None or transfer.superseded_at is not None or transfer.requires_confirmation
                    or (transfer.replacement_sessions_id or original_id) != session_id
                    or transfer.attendance_addition_undo != undo):
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Lượt thêm đã thay đổi. Tải lại danh sách để kiểm tra.")
            previous = self.repository.get_session(previous_id)
            if previous is None:
                raise AttendanceConflictError("SOURCE_UNAVAILABLE", "Ca trước đó đã bị hủy. Không thể trả học sinh về ca này.")
            now = clock.center_local_now()
            session = self._get_session(session_id)
            self._require_started(session, now)
            self._finalize_if_ended(session, now)
            self._finalize_if_ended(previous, now)
            old_transfer = undo["previous"]
            if (previous.attendance_closed_at is not None
                    and not (old_transfer and old_transfer["attendance_addition"] == "closed")
                    and self.repository.find_presence(previous_id, student_id) is None
                    and self.repository.find_closed_roster_entry(previous_id, student_id) is None):
                self.repository.record_absences(previous_id, [student_id])
            self.repository.remove_addition_attendance(session_id, student_id, now)
            self.transfers.restore_attendance_addition(transfer)

    def mark_present(self, session_id: int, student_id: int) -> None:
        self.set_status(session_id, student_id, "present")

    def set_status(self, session_id: int, student_id: int, status: AttendanceStatus) -> None:
        with self.repository.transaction():
            # Transfers acquire the student lock before touching sessions or enrollment.
            student_exists = self.repository.lock_student(student_id)
            session = self._get_session(session_id, lock=True)
            now = clock.center_local_now()
            if not student_exists:
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Học sinh không còn trong danh sách của buổi này.")
            self._require_started(session, now)
            self._finalize_if_ended(session, now)
            presence = self.repository.find_presence(session_id, student_id)
            entry = self.repository.find_closed_roster_entry(session_id, student_id)
            closed = session.attendance_closed_at is not None
            if presence is None and not self._can_set_status(session_id, student_id, now, closed=closed, has_entry=entry is not None):
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Học sinh không có trong danh sách điểm danh của buổi này.")

            if status == "present":
                if presence is None:
                    self.repository.mark_present(session_id, student_id, entry)
                return

            if presence is not None:
                self.repository.remove_presence(presence, now)
            # Keep a teacher's pending choice distinct from a recorded absence.
            self.repository.set_absence_entry(session_id, student_id, entry, pending=status == "pending")

    def _can_set_status(self, session_id: int, student_id: int, now: datetime, *, closed: bool, has_entry: bool) -> bool:
        added = self.repository.get_roster_additions(session_id, student_id=student_id)
        if closed:
            return has_entry or any(addition == "closed" for _, _, _, addition, _ in added)
        if added:
            return True
        assignments = self.repository.get_assignments(session_id, now, student_id=student_id)
        return any(current_id == session_id for _, _, _, current_id in assignments)

    def unmark_present(self, session_id: int, student_id: int) -> None:
        with self.repository.transaction():
            self.repository.lock_student(student_id)
            session = self._get_session(session_id, lock=True)
            now = clock.center_local_now()
            self._require_started(session, now)
            self._finalize_if_ended(session, now)
            presence = self.repository.find_presence(session_id, student_id)
            if presence is not None:
                self.repository.remove_presence(presence, now)
                entry = self.repository.find_closed_roster_entry(session_id, student_id)
                self.repository.set_absence_entry(session_id, student_id, entry, pending=True)

    def close_attendance(self, session_id: int) -> None:
        with self.repository.transaction():
            session = self._get_session(session_id, lock=True)
            now = clock.center_local_now()
            self._require_started(session, now)
            if session.attendance_closed_at is None and now < session.ends_at:
                raise AttendanceConflictError("SESSION_NOT_ENDED", "Vắng được tính tự động khi buổi học kết thúc.")
            self._finalize_if_ended(session, now)

    def finalize_due_attendance(self) -> int:
        now = clock.center_local_now()
        with self.repository.transaction():
            session_ids = self.repository.get_ended_session_ids(now, limit=50)
        finalized = 0
        for session_id in session_ids:
            with self.repository.transaction():
                session = self.repository.get_session(session_id, lock=True)
                if session is not None and session.attendance_closed_at is None and session.ends_at <= now:
                    self._finalize_if_ended(session, now)
                    finalized += 1
        return finalized

    def _finalize_if_ended(self, session: ClassSession, now: datetime) -> None:
        # Call while holding the session lock, before a write can change the completed roster.
        if session.attendance_closed_at is not None or now < session.ends_at:
            return
        existing = {student_id: pending for student_id, _, pending in self.repository.get_closed_roster_entries(session.id)}
        absent_ids = [row.student_id for row in self._get_students(session, now) if row.absent]
        self.repository.record_absences(session.id, [student_id for student_id in absent_ids if student_id not in existing])
        self.repository.finalize_pending_absences(session.id, [student_id for student_id in absent_ids if existing.get(student_id)])
        session.attendance_closed_at = session.ends_at

    def _get_transfer_origin(self, session: ClassSession, student_id: int, now: datetime, *, allow_ended_sessions: bool,
                             original_session_id: int | None = None) -> tuple[int, bool]:
        if not allow_ended_sessions:
            self._require_open(session, now)
        origins = {original_id for _, _, original_id, current_id in
                   self.repository.get_assignments(session.id, min(now, session.ends_at), student_id=student_id) if current_id == session.id}
        if original_session_id is not None:
            if original_session_id not in origins:
                raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Lượt chuyển ca đã thay đổi. Tải lại danh sách.")
            return original_session_id, len(origins) > 1
        if len(origins) != 1:
            raise AttendanceConflictError("ASSIGNMENT_CHANGED", "Không xác định được ca gốc. Nếu em có nhiều ca gốc, hãy dùng Sửa chuyển ca ở đúng ca gốc.")
        return origins.pop(), False

    def _get_transfer_presence(self, session_id: int, student_id: int, *, allow_correction: bool) -> SessionAttendance | None:
        presence = self.repository.find_presence(session_id, student_id)
        if presence is not None and not allow_correction:
            raise AttendanceConflictError("ALREADY_PRESENT", "Học sinh đã được ghi Có mặt ở ca hiện tại. Cần xác nhận bỏ kết quả này trước khi chuyển.")
        return presence

    def get_transfer_options(self, session_id: int, student_id: int, *, allow_present_correction: bool = False,
                             allow_ended_sessions: bool = False, original_session_id: int | None = None) -> AttendanceTransferOptions:
        session = self._get_session(session_id)
        now = clock.center_local_now()
        original_id, shared = self._get_transfer_origin(session, student_id, now, allow_ended_sessions=allow_ended_sessions,
                                                        original_session_id=original_session_id)
        presence = None if shared else self._get_transfer_presence(session_id, student_id,
                                               allow_correction=allow_present_correction and (allow_ended_sessions or session_id != original_id))
        options = self.transfers.list_replacement_sessions(
            grade=self.repository.get_session_grade(session), teaching_week=session.teaching_week,
            now=now, excluded_session_ids=[session_id], include_ended=allow_ended_sessions,
        )
        if not allow_ended_sessions:
            options = [option for option in options if option.ends_at > now]
        labels = self.repository.get_session_labels([option.id for option in options]) if options else {}
        return AttendanceTransferOptions(original_session_id=original_id, present_in_current_session=presence is not None, options=[
            AttendanceTransferOption(session_id=option.id, label=labels[option.id],
                                     starts_at=option.starts_at, ends_at=option.ends_at,
                                     closed=option.attendance_closed_at is not None or option.ends_at <= now) for option in options
        ])

    def transfer_student(self, session_id: int, student_id: int, request: AttendanceTransferRequest) -> None:
        with self.repository.transaction():
            self.repository.lock_student(student_id)
            self.transfers.lock_sessions([request.original_session_id, session_id, request.target_session_id])
            session = self._get_session(session_id)
            now = clock.center_local_now()
            original_id, shared = self._get_transfer_origin(session, student_id, now, allow_ended_sessions=request.allow_ended_sessions,
                                                            original_session_id=request.original_session_id)
            presence = None if shared else self._get_transfer_presence(session_id, student_id,
                                                   allow_correction=request.clear_current_presence and (request.allow_ended_sessions or session_id != original_id))
            if session.teaching_week is None or request.target_session_id == session.id:
                raise AttendanceConflictError("TARGET_UNAVAILABLE", "Buổi đích không hợp lệ.")
            target = self.transfers.get_replacement_session(
                session_id=request.target_session_id, grade=self.repository.get_session_grade(session),
                teaching_week=session.teaching_week, now=now, include_ended=request.allow_ended_sessions,
            )
            if (target is None or (not request.allow_ended_sessions and target.ends_at <= now)
                    or (target.starts_at, target.ends_at) != (request.expected_target_starts_at, request.expected_target_ends_at)):
                raise AttendanceConflictError("TARGET_UNAVAILABLE", "Buổi đích đã đổi giờ, kết thúc hoặc chốt. Chọn lại buổi.")
            if request.allow_ended_sessions:
                self._finalize_if_ended(session, now)
                self._finalize_if_ended(target, now)
            if presence is not None:
                self._require_started(session, now)
                self.repository.remove_presence(presence, now)
                if request.allow_ended_sessions and session_id == original_id:
                    original_entry = self.repository.find_closed_roster_entry(session_id, student_id)
                    self.repository.set_absence_entry(session_id, student_id, original_entry, pending=True)
            if not shared and request.allow_ended_sessions and session_id != original_id:
                wrong_roster_entry = self.repository.find_closed_roster_entry(session_id, student_id)
                if wrong_roster_entry is not None:
                    self._require_started(session, now)
                    self.repository.clear_absence_entry(wrong_roster_entry)
            if (target.starts_at <= now and (target.attendance_closed_at is not None or presence is not None)
                    and self.repository.find_presence(target.id, student_id) is None
                    and self.repository.find_closed_roster_entry(target.id, student_id) is None):
                self.repository.set_absence_entry(target.id, student_id, None, pending=True)
            self.transfers.set_replacement(student_id, original_id, None if target.id == original_id else target.id)
