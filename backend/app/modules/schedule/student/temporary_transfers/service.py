from app.core import clock
from app.modules.exams.homework import move_homework
from app.modules.notifications.student import transfer_notice
from app.modules.notifications.teacher import transfer_changed

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .repository import TemporaryTransferRepository
from .schemas import (
    ConfirmChangedTransferRequest,
    ConfirmTemporaryTransferRequest,
    ConfirmTemporaryTransferResponse,
    PendingTemporaryTransfer,
    TemporaryTransferChoice,
    TemporaryTransferConflictDetail,
    TemporaryTransferOption,
    TemporaryTransferOptionsResponse,
    TemporaryTransferSource,
)


class TemporaryTransferConflict(Exception):
    def __init__(self, detail: TemporaryTransferConflictDetail):
        super().__init__(detail.code)
        self.detail = detail


class TemporaryTransferService:
    def __init__(
        self,
        repository: TemporaryTransferRepository,
        schedule_repository: ScheduleRepository,
    ):
        self.repository = repository
        self.schedule_repository = schedule_repository

    def get_pending_confirmations(self, student_id: int) -> list[PendingTemporaryTransfer]:
        grade = self.schedule_repository.get_student_grade(student_id)
        if grade is None:
            raise StudentGradeNotFoundException()
        now = clock.center_local_now()
        progress = self.schedule_repository.get_current_schedule_progress(student_id, grade, now)
        return [
            PendingTemporaryTransfer(
                original_session_id=transfer.original_session_id,
                session_id=target.id,
                teaching_week=target.teaching_week,
                topic=target.topic,
                class_name=class_name,
                starts_at=target.starts_at,
                ends_at=target.ends_at,
            )
            for transfer, target, class_name in self.repository.list_pending_confirmations(
                student_id, grade, now, progress
            )
        ]

    def confirm_changed_transfer(
        self, student_id: int, original_id: int, request: ConfirmChangedTransferRequest,
    ) -> None:
        with self.repository.transaction():
            grade = self.schedule_repository.lock_student_grade(student_id)
            if grade is None:
                raise StudentGradeNotFoundException()
            self.repository.lock_sessions([original_id, request.target_session_id])
            now = clock.center_local_now()
            progress = self.schedule_repository.get_current_schedule_progress(student_id, grade, now)
            option = self.repository.get_confirmation_option(
                student_id, grade, now, progress, original_id, request.target_session_id,
            )
            if option is None:
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(code="TARGET_UNAVAILABLE"))
            transfer, target, _ = option
            if (
                target.starts_at != request.expected_target_starts_at
                or target.ends_at != request.expected_target_ends_at
            ):
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(
                    code="SESSION_TIME_CHANGED",
                    option=TemporaryTransferOption(
                        session_id=target.id, starts_at=target.starts_at, ends_at=target.ends_at
                    ),
                ))
            self.repository.record_source_absence_if_ended(student_id, original_id, now)
            transfer.requires_confirmation = False
            move_homework(self.repository.db, [student_id], original_id, target.starts_at, now)
            transfer_changed(self.repository.db, [student_id], None, target)
            transfer_notice(self.repository.db, [student_id], target.starts_at)

    def get_options(self, student_id: int, *, makeup: bool = False) -> TemporaryTransferOptionsResponse:
        grade = self.schedule_repository.get_student_grade(student_id)
        if grade is None:
            raise StudentGradeNotFoundException()

        now = clock.center_local_now()
        assignment = self.schedule_repository.get_first_unfinished_assignment(
            student_id=student_id, grade=grade, now=now, end_exclusive=True, makeup=makeup,
        )
        if assignment is None:
            return TemporaryTransferOptionsResponse(
                source=None, options=[], blocked_reason="NO_UPCOMING_SESSION"
            )

        original, current, enrollment_id = assignment
        source = TemporaryTransferSource(
            enrollment_id=enrollment_id,
            original_session_id=original.id,
            current_session_id=current.id,
            teaching_week=original.teaching_week,
            topic=current.topic,
            starts_at=current.starts_at,
            ends_at=current.ends_at,
            makeup=makeup,
        )
        if not makeup and current.attendance_closed_at is not None:
            return TemporaryTransferOptionsResponse(source=source, options=[], blocked_reason="NO_ELIGIBLE_SESSIONS")
        if original.teaching_week is None:
            return TemporaryTransferOptionsResponse(
                source=source, options=[], blocked_reason="MISSING_TEACHING_WEEK"
            )

        sessions = self.repository.list_student_options(
            grade=grade,
            teaching_week=original.teaching_week,
            now=now,
            current_session_id=current.id,
        )
        options = [
            TemporaryTransferChoice(
                session_id=session.id, starts_at=session.starts_at, ends_at=session.ends_at,
                class_name=class_name, topic=session.topic,
            )
            for session, class_name in sessions
        ]
        return TemporaryTransferOptionsResponse(
            source=source,
            options=options,
            blocked_reason=None if options else "NO_ELIGIBLE_SESSIONS",
        )

    def confirm_group(self, requests, original_id, current_id, target_id):
        if target_id == current_id:
            return {}
        with self.repository.transaction():
            grades = self.schedule_repository.lock_grades(sorted(requests))
            if len(set(grades.values())) != 1:
                return {}
            self.repository.lock_sessions([original_id, current_id, target_id], shared=True)
            now = clock.center_local_now()
            original, current, attended = self.repository.group_lessons(list(grades), original_id, current_id)
            if (not original or original.teaching_week is None or not current or
                    current.attendance_closed_at is not None or current.starts_at <= now):
                return {}
            target = self.repository.get_replacement_session(
                session_id=target_id, grade=next(iter(grades.values())), teaching_week=original.teaching_week, now=now)
            if target is None:
                return {}
            assignments = self.schedule_repository.simple_assignments(
                list(grades), now, end_exclusive=True, details=True)
            accepted = []
            for row in assignments:
                request = requests[row.user_id]
                if (row.user_id not in attended and row.original_id == original_id and row.current_id == current_id and
                        row.enrollment_id == request.expected_enrollment_id and
                        request.expected_week in (None, original.teaching_week) and
                        target.starts_at == request.expected_target_starts_at and
                        target.ends_at == request.expected_target_ends_at):
                    accepted.append(row.user_id)
            self.repository.set_group(accepted, original_id, target_id)
            move_homework(self.repository.db, accepted, original_id, target.starts_at, now)
            transfer_notice(self.repository.db, accepted, target.starts_at)
            transfer_changed(self.repository.db, accepted, current, target)
            return {uid: ConfirmTemporaryTransferResponse(original_session_id=original_id, current_session_id=target_id)
                    for uid in accepted}

    def confirm_transfer(
        self, student_id: int, original_session_id: int, request: ConfirmTemporaryTransferRequest,
        *, assistant: int | None = None,
    ) -> ConfirmTemporaryTransferResponse:
        with self.repository.transaction():
            grade = self.schedule_repository.lock_student_grade(student_id)
            if grade is None:
                raise StudentGradeNotFoundException()

            current_session_id = request.expected_current_session_id
            ids = {original_session_id, current_session_id, request.target_session_id}
            # Hold shared locks through commit, including the assigned classes for staff.
            if assistant is None:
                self.repository.lock_sessions(sorted(ids), shared=True)
            elif self.repository.managed_sessions(ids, assistant, lock=True) != ids:
                raise StudentGradeNotFoundException()
            now = clock.center_local_now()

            if not request.makeup and self.repository.is_attendance_closed(current_session_id):
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(code="SOURCE_CHANGED"))

            if self.schedule_repository.has_student_attended(student_id, current_session_id):
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(code="ALREADY_PRESENT"))

            assignment = self.schedule_repository.get_first_unfinished_assignment(
                student_id=student_id, grade=grade, now=now, end_exclusive=True, makeup=request.makeup,
            )
            if (
                assignment is None
                or assignment.enrollment_id != request.expected_enrollment_id
                or assignment.original.id != original_session_id
                or request.expected_week not in (None, assignment.original.teaching_week)
                or assignment.current.id != current_session_id
            ):
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(code="SOURCE_CHANGED"))

            original, current, _ = assignment
            if original.teaching_week is None or request.target_session_id == current.id:
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(code="TARGET_UNAVAILABLE"))

            target = self.repository.get_replacement_session(
                session_id=request.target_session_id,
                grade=grade,
                teaching_week=original.teaching_week,
                now=now,
            )
            if target is None:
                raise TemporaryTransferConflict(TemporaryTransferConflictDetail(code="TARGET_UNAVAILABLE"))
            if (
                target.starts_at != request.expected_target_starts_at
                or target.ends_at != request.expected_target_ends_at
            ):
                raise TemporaryTransferConflict(
                    TemporaryTransferConflictDetail(
                        code="SESSION_TIME_CHANGED",
                        option=TemporaryTransferOption(
                            session_id=target.id, starts_at=target.starts_at, ends_at=target.ends_at
                        ),
                    )
                )

            replacement_id = None if target.id == original.id else target.id
            self.repository.record_source_absence_if_ended(student_id, current.id, now)
            self.repository.set_replacement(student_id, original.id, replacement_id)
            move_homework(self.repository.db, [student_id], original.id, target.starts_at, now)
            transfer_changed(self.repository.db, [student_id], current, target)
            transfer_notice(self.repository.db, [student_id], target.starts_at)
            return ConfirmTemporaryTransferResponse(
                original_session_id=original.id, current_session_id=target.id
            )
