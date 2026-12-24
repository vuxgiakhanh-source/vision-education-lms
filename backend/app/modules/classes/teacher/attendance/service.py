from collections import Counter, defaultdict
from collections.abc import Callable
from datetime import datetime, timedelta
from unicodedata import normalize

from app.core import clock
from app.models.schedule import ClassSession, SessionAttendance
from app.modules.schedule.student.temporary_transfers.repository import (
    TemporaryTransferRepository,
)
from app.modules.sessions.teacher.schemas import TeachingSessionResponse
from app.modules.students.teacher.attention import episode_state

from .exceptions import (
    AttendanceClassNotFoundError,
    AttendanceConflictError,
    AttendanceDeadlockError,
    AttendanceSessionNotFoundError,
    AttendanceStudentNotFoundError,
)
from .repository import TeacherAttendanceRepository
from .schemas import (
    AttendanceAdditionCandidate,
    AttendanceAdditionOrigin,
    AttendanceAdditionRequest,
    AttendanceClass,
    AttendanceClassTotals,
    AttendanceStatus,
    AttendanceStudent,
    AttendanceTransferOption,
    AttendanceTransferOptions,
    AttendanceTransferRequest,
    ClassAttendanceSchedule,
    MonthAttendance,
    MonthAttendanceCell,
    MonthAttendanceSession,
    MonthAttendanceStudent,
    SessionAttendanceResponse,
    StudentAttendanceHistory,
    StudentAttendanceHistoryItem,
    StudentAttendanceMove,
    StudentAttendanceSummary,
)


class TeacherAttendanceService:
    def __init__(self, repository: TeacherAttendanceRepository, transfers: TemporaryTransferRepository):
        self.repository = repository
        self.transfers = transfers

    def get_classes(self) -> list[AttendanceClass]:
        return [AttendanceClass.model_validate(classroom) for classroom in self.repository.get_classes()]

    def unmarked_counts(self, sessions: list[ClassSession], now: datetime) -> dict[int, int]:
        return {
            sid: sum(row.assignment != "transferred_out" and not row.present and not row.absent for row in rows)
            for sid, rows in self._get_rosters(sessions, now).items()
        }

    def get_weekly_totals(self) -> list[AttendanceClassTotals]:
        now = clock.center_local_now()
        start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        counts = Counter(self._report_outcomes(now, start=start).values())
        return [AttendanceClassTotals(class_id=row.id, class_name=row.name, grade=row.grade,
                                      present=counts[row.id, True], absent=counts[row.id, False],
                                      active=row.ends_at is None or row.ends_at > now)
                for row in self.repository.get_classes() if row.ends_at is None or row.ends_at > start]

    def get_student_totals(self, ids: set[int]) -> dict[int, tuple[int, int]]:
        states = self.repository.grade_states(ids)
        now = clock.center_local_now()
        results = self._report_results(now, student_id=ids)
        current = [row for row in results if row[5] in states and self._current(row[2], row[4], states[row[5]])]
        outcomes = self._report_outcomes(now, results=current)
        counts = Counter((key[0], present) for key, (_, present) in outcomes.items())
        return {uid: (counts[uid, True], counts[uid, False]) for uid in ids}

    @staticmethod
    def _current(grade, started, state):
        return grade == state.grade and (state.promoted_at is None or started >= state.promoted_at)

    def _current_outcomes(self, now, results, state):
        current = [row for row in results if self._current(row[2], row[4], state)]
        return self._report_outcomes(now, results=current)

    @staticmethod
    def _summary(events) -> StudentAttendanceSummary:
        outcomes = [present for _, present in events]
        episode, recovered = episode_state(events)
        total = len(outcomes)
        present = sum(outcomes)
        recent = outcomes[-5:]
        absences = recent.count(False)
        return StudentAttendanceSummary(
            present=present, absent=total - present, percent=round(100 * present / total) if total else None,
            recent_absences=absences, recent_total=len(recent), absence_warning=episode is not None,
            absence_episode=episode, recovered_absence=recovered,
        )

    def directory_summaries(self, now: datetime, students: list[dict]) -> dict[int, StudentAttendanceSummary]:
        grouped = defaultdict(list)
        by_id = {student["id"]: student for student in students}
        results = []
        # Filter before grouping so an old presence cannot override a new absence.
        for row in self._report_results(now):
            _, class_id, grade, _, started, student_id, _ = row
            student = by_id.get(student_id)
            if student is None:
                continue
            if student.get("_archived"):
                if class_id == student["classroom_id"]:
                    results.append(row)
            elif grade == student["grade"] and (student["promoted_at"] is None or started >= student["promoted_at"]):
                results.append(row)
        for key, (_, present) in self._report_outcomes(now, results=results).items():
            grouped[key[0]].append((key[1:], present))
        return {student_id: self._summary(values) for student_id, values in grouped.items()}

    def get_student_history(self, student_id: int) -> StudentAttendanceHistory:
        state = self.repository.grade_state(student_id)
        if state is None:
            raise AttendanceStudentNotFoundError("Không tìm thấy học sinh.")
        now = clock.center_local_now()
        results = self._report_results(now, student_id=student_id)
        outcomes = self._current_outcomes(now, results, state)
        summary = self._summary([(key[1:], present) for key, (_, present) in outcomes.items()])
        classes = self.repository.history_class_names({row[1] for row in results})
        sessions = [
            StudentAttendanceHistoryItem(session_id=session_id, class_name=classes[class_id],
                                         class_id=class_id, grade=grade, current_grade=self._current(grade, starts_at, state),
                                         starts_at=starts_at.replace(tzinfo=clock.CENTER_TZ), present=present)
            for session_id, class_id, grade, _, starts_at, _, present in sorted(results, key=lambda row: (row[4], row[0]), reverse=True)
        ]
        moves = [StudentAttendanceMove(kind="temporary", from_class=source, to_class=target,
                                       at=starts_at.replace(tzinfo=clock.CENTER_TZ))
                 for source, target, starts_at in self.repository.get_student_transfer_history(student_id)]
        enrollments = self.repository.get_student_enrollment_history(student_id)
        for (previous, source), (current, target) in zip(enrollments, enrollments[1:]):
            if previous.class_id != current.class_id and previous.ends_at == current.starts_at:
                moves.append(StudentAttendanceMove(kind="permanent", from_class=source, to_class=target,
                                                    at=current.starts_at.replace(tzinfo=clock.CENTER_TZ)))
        return StudentAttendanceHistory(**summary.model_dump(),
                                        sessions=sessions, moves=sorted(moves, key=lambda move: move.at, reverse=True))

    def _report_results(self, now: datetime, *, start: datetime | None = None, student_id: int | set[int] | None = None):
        results = list(self.repository.get_report_results(now, start, student_id))
        recorded = {(row[0], row[5]) for row in results}
        unclosed = self.repository.get_unclosed_report_sessions(now, start, student_id)
        group = student_id if isinstance(student_id, set) else None
        roster_id = student_id if group is None else next(iter(group)) if len(group) == 1 else None
        rosters = self._get_rosters([session for session, _ in unclosed], now, student_id=roster_id)
        for session, grade in unclosed:
            results.extend(
                (session.id, session.class_id, grade, session.teaching_week, session.starts_at, row.student_id, False)
                for row in rosters[session.id]
                if row.absent and (group is None or row.student_id in group) and (session.id, row.student_id) not in recorded
            )
        return results

    def _report_outcomes(self, now: datetime, *, start: datetime | None = None, student_id: int | None = None,
                         results=None):
        if results is None:
            results = self._report_results(now, start=start, student_id=student_id)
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
                    id=session.id, class_id=classroom.id, class_name=classroom.name, grade=classroom.grade,
                    teaching_week=session.teaching_week, topic=session.topic,
                    starts_at=session.starts_at.replace(tzinfo=clock.CENTER_TZ),
                    ends_at=session.ends_at.replace(tzinfo=clock.CENTER_TZ),
                )
                for session in sessions
            ],
        )

    @staticmethod
    def _month_cell(row, moved_results) -> MonthAttendanceCell:
        if row.assignment == "transferred_out":
            result = moved_results.get((row.destination_session_id, row.student_id))
            cell = MonthAttendanceCell(
                status="moved", destination=row.destination, moved_result=result,
                awaiting_makeup=row.absent and result is None,
            )
        else:
            cell = MonthAttendanceCell(status="present" if row.present else "absent" if row.absent else "unmarked")
        return cell

    def archive_results(self, sessions, now):
        # Resolve unclosed absences and make-up lessons exactly as in the monthly report.
        rosters = self._get_rosters(sessions, now)
        moved = self._moved_results(rosters.values(), now)
        for session in sessions:
            for row in rosters[session.id]:
                if row.assignment == "transferred_in":
                    continue
                result = self._month_cell(row, moved).result
                if result in ("present", "absent"):
                    yield (session.class_id, row.student_id), result == "present"

    def get_month_totals(self, year: int, month: int) -> list[AttendanceClassTotals]:
        now = clock.center_local_now()
        sessions = self.repository.month_sessions(
            datetime(year, month, 1), datetime(year + month // 12, month % 12 + 1, 1), now,
        )
        rosters = self._get_rosters(sessions, now)
        moved_results = self._moved_results(rosters.values(), now)
        counts = Counter(
            (session.class_id, self._month_cell(row, moved_results).result)
            for session in sessions for row in rosters[session.id] if row.assignment != "transferred_in"
        )
        return [AttendanceClassTotals(class_id=row.id, class_name=row.name, grade=row.grade,
                                      present=counts[row.id, "present"], absent=counts[row.id, "absent"])
                for row in self.repository.get_classes()]

    def month_report(self, class_id: int, year: int, month: int, *, include_notes: bool = True) -> MonthAttendance:
        """Điểm danh của lớp trong một tháng, mỗi ô lấy đúng trạng thái tab Điểm danh đang hiện."""
        classroom = self.repository.get_class(class_id)
        if classroom is None:
            raise AttendanceClassNotFoundError("Không tìm thấy lớp học.")
        start = datetime(year, month, 1)
        end = datetime(year + month // 12, month % 12 + 1, 1)
        now = clock.center_local_now()
        sessions = [session for session in self.repository.get_class_sessions(class_id) if start <= session.starts_at < end]
        students: dict[int, MonthAttendanceStudent] = {}
        rosters = self._get_rosters([session for session in sessions if session.starts_at <= now], now)
        moved_results = self._moved_results(rosters.values(), now)
        for session in sessions:
            if session.starts_at > now:
                continue
            notes = self.repository.get_student_notes(session.id) if include_notes else {}
            for row in rosters[session.id]:
                # Học sinh lớp khác sang học bù không thuộc bảng của lớp này.
                if row.assignment == "transferred_in":
                    continue
                cell = self._month_cell(row, moved_results)
                cell.note = notes.get(row.student_id)
                student = students.setdefault(row.student_id, MonthAttendanceStudent(
                    student_id=row.student_id, full_name=row.full_name, cells={},
                ))
                student.cells[session.id] = cell
        return MonthAttendance(
            class_name=classroom.name, year=year, month=month,
            sessions=[
                MonthAttendanceSession(id=session.id, teaching_week=session.teaching_week,
                                       starts_at=session.starts_at, started=session.starts_at <= now)
                for session in sessions
            ],
            students=sorted(students.values(), key=lambda row: (
                normalize("NFC", row.full_name.split()[-1] if row.full_name.split() else "").casefold(),
                normalize("NFC", row.full_name).casefold(), row.student_id,
            )),
        )

    def _moved_results(self, rosters, now: datetime) -> dict[tuple[int, int], str]:
        """Kết quả ở ca đích của các em đã đổi ca, theo (ID buổi đích, ID học sinh)."""
        targets = {row.destination_session_id for roster in rosters for row in roster if row.assignment == "transferred_out"}
        if not targets:
            return {}
        arrived = self._get_rosters(self.repository.get_started_sessions(targets, now), now)
        return {
            (session_id, row.student_id): "present" if row.present else "absent"
            for session_id, roster in arrived.items() for row in roster if row.present or row.absent
        }

    def _get_session(self, session_id: int, *, lock: bool = False,
                     viewer: tuple[int, int] | None = None, read: bool = False) -> ClassSession:
        session = self.repository.get_session(session_id, lock=lock, viewer=viewer, read=read)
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
        return self._get_rosters([session], now, student_id=student_id)[session.id]

    def _get_rosters(self, sessions: list[ClassSession], now: datetime, *,
                     student_id: int | None = None) -> dict[int, list[AttendanceStudent]]:
        """Danh sách điểm danh theo ID buổi. Số truy vấn không tăng theo số buổi."""
        ids = [session.id for session in sessions]
        if not ids:
            return {}

        def by_session(rows):
            grouped = defaultdict(list)
            for row in rows:
                grouped[row[0]].append(tuple(row[1:]))
            return grouped

        assignments = by_session(self.repository.list_assignments(ids, now, student_id=student_id))
        additions = by_session(self.repository.list_roster_additions(ids, student_id=student_id))
        recorded = by_session(self.repository.list_recorded_students(ids, student_id=student_id))
        entries = by_session(self.repository.list_closed_roster_entries(ids, student_id=student_id))
        label_ids = {current_id for session_id, rows in assignments.items() for *_, current_id in rows if current_id != session_id}
        label_ids |= {undo["session_id"] for rows in additions.values() for *_, undo in rows if undo}
        labels = self.repository.get_session_labels(label_ids) if label_ids else {}
        return {session.id: self._build_roster(session, now, assignments[session.id], additions[session.id],
                                               recorded[session.id], entries[session.id], labels)
                for session in sessions}

    @staticmethod
    def _build_roster(session: ClassSession, now: datetime, assignments, additions, recorded, entries,
                      labels: dict[int, str]) -> list[AttendanceStudent]:
        session_id = session.id
        closed = session.attendance_closed_at is not None
        ended = now >= session.ends_at
        students: dict[int, AttendanceStudent] = {}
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
                    destination=labels.get(current_id),
                    destination_session_id=current_id if assignment == "transferred_out" else None,
                )

        for student_id, name, original_id, addition, undo in additions:
            students[student_id] = AttendanceStudent(
                student_id=student_id, full_name=name, assignment="assigned" if original_id == session_id else "transferred_in",
                present=False, can_mark_after_close=addition == "closed",
                removal_id=undo["id"] if undo else None,
                previous_session_label=labels.get(undo["session_id"]) if undo else None,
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

    def get_attendance(self, session_id: int, *, viewer: tuple[int, int] | None = None) -> SessionAttendanceResponse:
        session = self._get_session(session_id, viewer=viewer, read=True)
        handled_by = None
        if self.repository.assistant is not None:
            holder, name = self.repository.duty_holder(session_id)
            if holder != self.repository.assistant:
                handled_by = name or "giáo viên"  # Buổi trước khi trợ giảng được giao lớp.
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
            session_id=session_id, can_mark=session.starts_at <= now and handled_by is None,
            students=students,
            closed_at=session.attendance_closed_at or (session.ends_at if now >= session.ends_at else None),
            can_add=session.teaching_week is not None and handled_by is None,
            note=session.attendance_note,
            handled_by=handled_by,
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
            raise AttendanceConflictError("MISSING_TEACHING_WEEK", "Buổi này chưa có số thứ tự.")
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
        # A concurrent add may have committed already. Reacquire both locks and
        # check the roster again, never replay just the failed SQL statement.
        try:
            self._add_student_once(session_id, student_id, request)
        except AttendanceDeadlockError:
            self._add_student_once(session_id, student_id, request)

    def _add_student_once(self, session_id: int, student_id: int, request: AttendanceAdditionRequest) -> None:
        with self.repository.addition_transaction():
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

    def set_status(self, session_id: int, student_id: int, status: AttendanceStatus, *,
                   actor: tuple[int, str, str | None] | None = None) -> bool:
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
                return False

            if presence is not None:
                self.repository.remove_presence(presence, now)
            audited = closed and status == "pending" and (presence is not None or (entry is not None and not entry.pending))
            if audited:
                if actor is None:
                    raise ValueError("Missing attendance actor")
                self.repository.record_reset(session_id, student_id, actor, presence is not None)
            # Keep a teacher's pending choice distinct from a recorded absence.
            self.repository.set_absence_entry(session_id, student_id, entry, pending=status == "pending")
            return audited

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

    def finalize_due_attendance(self, *, on_committed: Callable[[], None] | None = None) -> int:
        now = clock.center_local_now()
        with self.repository.transaction():
            session_ids = self.repository.get_ended_session_ids(now, limit=50)
        finalized = 0
        for session_id in session_ids:
            with self.repository.transaction():
                session = self.repository.get_session(session_id, lock=True)
                if session is None or session.attendance_closed_at is not None or session.ends_at > now:
                    continue
                self._finalize_if_ended(session, now)
            finalized += 1
            if on_committed is not None:
                on_committed()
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
                   self.repository.get_assignments(session.id, now, student_id=student_id) if current_id == session.id}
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
