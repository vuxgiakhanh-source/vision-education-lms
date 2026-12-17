from datetime import date, datetime, time, timedelta

from app.core import clock
from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .repository import WeeklyScheduleRepository
from .schemas import WeeklyScheduleResponse


class WeeklyScheduleService:
    def __init__(
        self,
        repository: WeeklyScheduleRepository,
        schedule_repository: ScheduleRepository,
    ):
        self.repository = repository
        self.schedule_repository = schedule_repository

    def get_weekly_sessions(self, user_id: int, selected_date: date) -> WeeklyScheduleResponse:
        grade_state = self.repository.get_grade_state(user_id)
        if grade_state is None:
            raise StudentGradeNotFoundException()
        current_grade, promoted_at = grade_state

        monday = selected_date - timedelta(days=selected_date.weekday())
        week_start = datetime.combine(monday, time.min)
        week_end = week_start + timedelta(days=7)
        now = clock.center_local_now()
        grade_windows = self._grade_windows(user_id, current_grade, promoted_at, week_start, week_end, now)

        sessions = []
        my_session_ids = []
        transferred_session_ids = []
        for grade, starts_from, starts_before in grade_windows:
            grade_sessions = self.repository.get_sessions_in_range(grade, starts_from, starts_before)
            if not grade_sessions:
                continue
            sessions.extend(grade_sessions)
            session_ids = [session.id for session in grade_sessions]
            progress = (
                self.schedule_repository.get_current_schedule_progress(user_id, grade, now)
                if grade == current_grade else None
            )
            enrolled_ids = self.schedule_repository.get_enrolled_session_ids(user_id, session_ids, progress)
            transfers = self.schedule_repository.get_student_transfers_for_sessions(user_id, session_ids, progress)
            original_ids = {transfer.original_session_id for transfer in transfers}
            assigned_ids = enrolled_ids | {transfer.replacement_sessions_id for transfer in transfers}
            teaching_weeks = {session.teaching_week for session in grade_sessions if session.teaching_week is not None}
            attendance = self.schedule_repository.get_relevant_attendances(user_id, grade, session_ids, teaching_weeks, now)
            attended_ids = {session_id for session_id, _ in attendance}
            attended_weeks = {week for _, week in attendance if week is not None}
            for session in grade_sessions:
                if session.id in attended_ids:
                    my_session_ids.append(session.id)
                elif session.id in original_ids:
                    transferred_session_ids.append(session.id)
                elif session.id in assigned_ids and session.teaching_week not in attended_weeks:
                    my_session_ids.append(session.id)

        return WeeklyScheduleResponse(
            week_start=monday,
            sessions=sessions,
            my_session_ids=my_session_ids,
            transferred_session_ids=transferred_session_ids,
        )

    def _grade_windows(
        self, user_id: int, current_grade: int, promoted_at: datetime | None,
        week_start: datetime, week_end: datetime, now: datetime,
    ) -> list[tuple[int, datetime, datetime]]:
        if promoted_at is not None and week_start < promoted_at < week_end:
            # A correction can change the current grade without changing the promotion date.
            earlier = self.repository.get_grade_enrollments(user_id, week_start, promoted_at)
            previous = earlier[-1].grade if earlier else max(10, current_grade - 1)
            return [(previous, week_start, promoted_at), (current_grade, promoted_at, week_end)]
        if week_end > now or promoted_at == week_start:
            return [(current_grade, week_start, week_end)]

        enrollments = self.repository.get_grade_enrollments(user_id, week_start, week_end)
        if not enrollments:
            return [(current_grade, week_start, week_end)]

        # Sau một lần lên khối tiếp theo, ghi danh là mốc còn lại để đọc tuần của khối cũ.
        windows = []
        grade = enrollments[0].grade
        starts_from = week_start
        for next_grade, enrolled_at in enrollments[1:]:
            if next_grade != grade:
                if enrolled_at > starts_from:
                    windows.append((grade, starts_from, enrolled_at))
                grade = next_grade
                starts_from = max(starts_from, enrolled_at)
        windows.append((grade, starts_from, week_end))
        return windows
