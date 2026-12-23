from app.core.clock import center_local_now
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService

from ..results.service import StudentResultsService
from .repository import StudentDirectoryRepository


class StudentDirectoryService:
    def __init__(self, repo: StudentDirectoryRepository, attendance: TeacherAttendanceService,
                 results: StudentResultsService):
        self.repo = repo
        self.attendance = attendance
        self.results = results

    def directory(self, teacher_id: int, *, now=None):
        now = now or center_local_now()
        students = self.repo.directory(now)
        if not students:
            return []
        summaries = self.attendance.directory_summaries(now, students)
        for student in students:
            student.pop("promoted_at")
            student.pop("access_version", None)
            student.pop("enrollment_version", None)
            student["attendance"] = summaries.get(student["id"])
        return self.results.enrich_directory(teacher_id, students, now=now)
