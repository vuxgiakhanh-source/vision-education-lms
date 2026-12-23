from app.core import clock

from ..exceptions import StudentGradeNotFoundException
from ..repository import ScheduleRepository
from .schemas import UpcomingSessionResponse


class StudentUpcomingSessionService:
    def __init__(self, repository: ScheduleRepository):
        self.repository = repository

    def upcoming_group(self, ids):
        # Lịch sắp tới bỏ qua tuần đã điểm danh ngay trong truy vấn phân buổi.
        rows = self.repository.simple_assignments(ids, clock.center_local_now(), end_exclusive=False, upcoming=True)
        lessons = self.repository.assignment_lessons(rows)
        result = {}
        for row in rows:
            if row.current_id is None:
                result[row.user_id] = None
            else:
                lesson, class_name, grade = lessons[row.current_id]
                result[row.user_id] = UpcomingSessionResponse(
                    class_name=class_name, grade=grade, topic=lesson.topic,
                    starts_at=lesson.starts_at, ends_at=lesson.ends_at)
        return result

    def get_upcoming_session(self, student_id: int) -> UpcomingSessionResponse | None:
        grade = self.repository.get_student_grade(student_id)
        if grade is None:
            raise StudentGradeNotFoundException()

        assignment = self.repository.get_first_unfinished_assignment(
            student_id=student_id, grade=grade, now=clock.center_local_now()
        )
        if assignment is None:
            return None

        current = assignment.current
        return UpcomingSessionResponse(
            class_name=self.repository.get_class_name(current.class_id),
            grade=grade, topic=current.topic, starts_at=current.starts_at, ends_at=current.ends_at
        )
