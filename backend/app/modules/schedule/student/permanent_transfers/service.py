from datetime import datetime

from app.core import clock
from app.models.classroom import Class
from app.models.schedule import ClassSession
from app.modules.exams.homework import reassign_homework
from app.modules.notifications.student import schedule_notice
from app.modules.notifications.teacher import transfer_changed

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .repository import PermanentTransferRepository
from .schemas import (
    ConfirmPermanentTransferRequest,
    ConfirmPermanentTransferResponse,
    FirstSession,
    FirstSessionSnapshot,
    PermanentTransferConflictDetail,
    PermanentTransferOption,
    PermanentTransferOptionsResponse,
    TransferClass,
)


class PermanentTransferConflict(Exception):
    def __init__(self, detail: PermanentTransferConflictDetail):
        super().__init__(detail.code)
        self.detail = detail


def _transfer_class(classroom: Class) -> TransferClass:
    return TransferClass(class_id=classroom.id, class_name=classroom.name)


def _first_session(session: ClassSession | None) -> FirstSession | None:
    if session is None:
        return None
    return FirstSession(
        session_id=session.id,
        teaching_week=session.teaching_week,
        topic=session.topic,
        starts_at=session.starts_at,
        ends_at=session.ends_at,
    )


class PermanentTransferService:
    def __init__(self, repository: PermanentTransferRepository, schedule_repository: ScheduleRepository):
        self.repository = repository
        self.schedule_repository = schedule_repository

    def get_options(self, student_id: int, *, now: datetime | None = None,
                    assistant: int | None = None) -> PermanentTransferOptionsResponse:
        grade = self.schedule_repository.get_student_grade(student_id)
        if grade is None:
            raise StudentGradeNotFoundException()

        now = now if now is not None else clock.center_local_now()
        current = self.repository.get_current_enrollment(student_id, now)
        completed_through = self.schedule_repository.get_completed_through_week(student_id, grade, now)
        if current is None:
            return PermanentTransferOptionsResponse(
                current_class=None,
                current_enrollment_id=None,
                completed_through_teaching_week=completed_through,
                options=[],
            )

        current_class = self.repository.get_class(current.class_id)
        classroom_options = self.repository.list_target_classes(current.class_id, grade, now)
        if assistant is not None:
            if current_class.assistant_id != assistant:
                raise StudentGradeNotFoundException()
            classroom_options = [group for group in classroom_options if group.assistant_id == assistant]
        class_ids = [classroom.id for classroom in classroom_options]
        counts = self.repository.get_enrollment_counts(class_ids, now)
        sessions = self.repository.get_first_sessions(class_ids, completed_through or 0, now)
        return PermanentTransferOptionsResponse(
            current_class=_transfer_class(current_class),
            current_enrollment_id=current.id,
            completed_through_teaching_week=completed_through,
            options=[
                PermanentTransferOption(
                    class_id=classroom.id,
                    class_name=classroom.name,
                    is_full=counts.get(classroom.id, 0) >= classroom.default_capacity,
                    first_session=_first_session(sessions.get(classroom.id)),
                )
                for classroom in classroom_options
            ],
        )

    def confirm_group(self, requests, target_id):
        """Move a cohort only when the same source, progress and first lesson apply."""
        with self.repository.transaction():
            grades = self.schedule_repository.lock_grades(sorted(requests))
            current = self.schedule_repository.lock_enrollments(
                [r.expected_current_enrollment_id for r in requests.values()], list(grades), clock.center_local_now())
            eligible = {uid: row for uid, row in current.items() if uid in grades and uid in requests
                        and row.id == requests[uid].expected_current_enrollment_id}
            sources = {row.class_id for row in eligible.values()}
            if len(sources) != 1 or target_id in sources:
                return {}
            source_id = sources.pop()
            classes = self.repository.lock_classes([source_id, target_id])
            target = classes.get(target_id)
            if target is None or classes[source_id].ends_at is not None:
                return {}
            now = clock.center_local_now().replace(microsecond=0)
            completed = self.schedule_repository.completed_weeks(list(eligible), target.grade, now)
            progress = {completed.get(uid) or 0 for uid in eligible}
            if len(progress) != 1:
                return {}
            week = progress.pop()
            candidate = self.repository.lock_first_session(target.id, week, now)
            now = clock.center_local_now().replace(microsecond=0)
            if (candidate and candidate.ends_at <= now) or (target.ends_at and target.ends_at <= now):
                return {}
            first = _first_session(candidate)
            snapshot = FirstSessionSnapshot(**first.model_dump(exclude={"topic"})) if first else None
            accepted = [row for uid, row in eligible.items() if grades[uid] == target.grade
                        and requests[uid].expected_first_session == snapshot
                        and (row.ends_at is None or row.ends_at > now)]
            used = self.repository.get_enrollment_counts([target.id], now).get(target.id, 0)
            if not accepted or used + len(accepted) > target.default_capacity:
                return {}
            self.repository.supersede_group([row.student_id for row in accepted], now)
            new = self.repository.replace_group(accepted, target.id, now, week, first.session_id if first else None)
            reassign_homework(self.repository.db, list(new), target.grade, now)
            transfer_changed(self.repository.db, list(new), classes[source_id], target, permanent=True)
            schedule_notice(self.repository.db, new, "Đã chuyển lớp", f"Lớp mới của em là {target.name}.")
            return {uid: ConfirmPermanentTransferResponse(
                new_class=_transfer_class(target), enrollment_id=row.id, transferred_at=now, first_session=first,
            ) for uid, row in new.items()}

    def confirm_transfer(
        self, student_id: int, request: ConfirmPermanentTransferRequest, *, assistant: int | None = None
    ) -> ConfirmPermanentTransferResponse:
        with self.repository.transaction():
            grade = self.schedule_repository.lock_student_grade(student_id)
            if grade is None:
                raise StudentGradeNotFoundException()

            current = self.repository.lock_current_enrollment(
                student_id, request.expected_current_enrollment_id, clock.center_local_now()
            )
            if current is None:
                raise PermanentTransferConflict(PermanentTransferConflictDetail(code="SOURCE_CHANGED"))

            locked_classes = self.repository.lock_classes([current.class_id, request.target_class_id])
            now = clock.center_local_now().replace(microsecond=0)
            source = locked_classes[current.class_id]
            if assistant is not None and (
                source.assistant_id != assistant or request.target_class_id not in locked_classes
                or locked_classes[request.target_class_id].assistant_id != assistant
            ):
                raise StudentGradeNotFoundException()
            source_end = self.repository.senior_class_end(source.id) if source.grade == 12 and source.ends_at else None
            if source_end is not None and source_end <= now:
                raise PermanentTransferConflict(PermanentTransferConflictDetail(code="SOURCE_CHANGED"))
            target = locked_classes.get(request.target_class_id)
            if (
                target is None
                or target.id == current.class_id
                or target.grade != grade
            ):
                raise PermanentTransferConflict(PermanentTransferConflictDetail(code="TARGET_UNAVAILABLE"))

            completed_through = self.schedule_repository.get_completed_through_week(student_id, grade, now) or 0
            while True:
                candidate = self.repository.lock_first_session(target.id, completed_through, now)
                now = clock.center_local_now().replace(microsecond=0)
                if candidate is None or candidate.ends_at > now:
                    break
            if target.ends_at is not None and target.ends_at <= now:
                raise PermanentTransferConflict(PermanentTransferConflictDetail(code="TARGET_UNAVAILABLE"))
            if current.ends_at is not None and current.ends_at <= now:
                raise PermanentTransferConflict(PermanentTransferConflictDetail(code="SOURCE_CHANGED"))

            # Count after locking the class so competing transfers cannot claim the same seat.
            counts = self.repository.get_enrollment_counts([target.id], now)
            if counts.get(target.id, 0) >= target.default_capacity:
                raise PermanentTransferConflict(PermanentTransferConflictDetail(code="CLASS_FULL"))

            first = _first_session(candidate)
            snapshot = FirstSessionSnapshot(**first.model_dump(exclude={"topic"})) if first else None
            if request.expected_first_session != snapshot:
                raise PermanentTransferConflict(
                    PermanentTransferConflictDetail(code="FIRST_SESSION_CHANGED", first_session=first)
                )

            self.repository.supersede_unfinished_temporary_transfers(student_id, now)
            enrollment = self.repository.replace_enrollment(
                current=current,
                target_class_id=target.id,
                now=now,
                completed_through=completed_through,
                entry_session_id=first.session_id if first else None,
            )
            reassign_homework(self.repository.db, [student_id], target.grade, now)
            transfer_changed(self.repository.db, [student_id], source, target, permanent=True)
            schedule_notice(self.repository.db, [student_id], "Đã chuyển lớp", f"Lớp mới của em là {target.name}.")
            return ConfirmPermanentTransferResponse(
                new_class=_transfer_class(target),
                enrollment_id=enrollment.id,
                transferred_at=now,
                first_session=first,
            )
