from decimal import Decimal

from app.core import clock
from app.modules.exams.domain.result import exam_result
from app.modules.students.teacher.results.service import rounded

from .exceptions import ClassNotFound
from .repository import ClassGradesRepository
from .schemas import ClassGrades, GradeCell, GradeExam, GradeStudent


class ClassGradesService:
    def __init__(self, repository: ClassGradesRepository):
        self.repo = repository

    def get(self, teacher_id: int, class_id: int) -> ClassGrades:
        # Đọc trong một transaction để danh sách lớp, kỳ thi và lượt làm cùng một ảnh chụp dữ liệu.
        with self.repo.transaction():
            classroom = self.repo.classroom(class_id)
            if classroom is None:
                raise ClassNotFound("Không tìm thấy lớp học.")
            now = clock.center_local_now()
            name = classroom.name
            members = self.repo.members(classroom, now)
            exams = self.repo.exams(teacher_id, class_id, now)
            exam_ids = [exam.id for exam in exams]
            student_ids = [member["id"] for member in members]
            assigned, attempts = {}, {}
            if exam_ids and student_ids:
                assigned = self.repo.participants(class_id, exam_ids, student_ids)
                attempts = {(a.exam_id, a.student_id): a for a in self.repo.latest_attempts(exam_ids, student_ids)}

            posted = self.repo.posted(teacher_id, class_id)
            exams.extend({row.id: row for row in posted}.values())
            for row in posted:
                assigned[row.id, row.student_id] = (True, None)
                attempts[row.id, row.student_id] = row

        students = []
        for member in members:
            cells, exact = [], []
            for exam in exams:
                cell, value = self._cell(exam, member["id"], assigned, attempts, now)
                cells.append(cell)
                if value is not None:
                    exact.append(value)
            # Trung bình trên điểm chưa làm tròn. Bỏ thi tính 0, cùng cách tính với hồ sơ học sinh và báo cáo.
            average = rounded(sum(exact, Decimal(0)) / len(exact)) if exact else None
            students.append(GradeStudent(id=member["id"], full_name=member["full_name"],
                                         date_of_birth=member.get("date_of_birth"), average=average,
                                         needs_attention=average is not None and average < 5, cells=cells))
        return ClassGrades(
            name=name,
            exams=[GradeExam(id=e.id, title=e.title, opens_at=e.opens_at, closes_at=e.closes_at) for e in exams],
            students=students,
        )

    @staticmethod
    def _cell(exam, student_id, assigned, attempts, now) -> tuple[GradeCell, Decimal | None]:
        if (exam.id, student_id) not in assigned:
            return GradeCell(exam_id=exam.id, status="not_assigned"), None
        attempt = attempts.get((exam.id, student_id))
        if exam.id < 0:
            return GradeCell(exam_id=exam.id, status="scored", score=rounded(attempt.score)), attempt.score
        required, due_at = assigned[exam.id, student_id]
        result = exam_result(
            attempt_status=attempt and attempt.status, submitted_at=attempt and attempt.submitted_at,
            score=attempt and attempt.score, max_score=attempt and attempt.max_score,
            closes_at=due_at or exam.closes_at, must_take=required, now=now,
        )
        shown = rounded(result.score) if result.score is not None else None
        return GradeCell(exam_id=exam.id, status=result.status, score=shown), result.score
