from decimal import Decimal

from app.core import clock
from app.modules.students.teacher.results.service import needs_attention, rounded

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
            assigned, attempts = set(), {}
            if exam_ids and student_ids:
                assigned = self.repo.participants(class_id, exam_ids, student_ids)
                attempts = {(a.exam_id, a.student_id): a for a in self.repo.latest_attempts(exam_ids, student_ids)}

            posted = self.repo.posted(teacher_id, class_id)
            exams.extend({row.id: row for row in posted}.values())
            for row in posted:
                assigned.add((row.id, row.student_id))
                attempts[row.id, row.student_id] = row

        students = []
        for member in members:
            cells, exact = [], []
            for exam in exams:
                cell, value = self._cell(exam, member["id"], assigned, attempts, now)
                cells.append(cell)
                if value is not None:
                    exact.append(value)
            # Trung bình trên điểm chưa làm tròn, cùng cách tính với hồ sơ học sinh.
            average = rounded(sum(exact, Decimal(0)) / len(exact)) if exact else None
            students.append(GradeStudent(id=member["id"], full_name=member["full_name"],
                                         date_of_birth=member.get("date_of_birth"), average=average,
                                         needs_attention=needs_attention(average), cells=cells))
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
        if attempt is None:
            return GradeCell(exam_id=exam.id, status="open" if now < exam.closes_at else "missing"), None
        if attempt.status == "in_progress" or attempt.submitted_at is None:
            return GradeCell(exam_id=exam.id, status="in_progress"), None
        if attempt.score is None or not attempt.max_score or attempt.max_score <= 0:
            return GradeCell(exam_id=exam.id, status="ungraded"), None
        value = attempt.score * 10 / attempt.max_score
        return GradeCell(exam_id=exam.id, status="scored", score=rounded(value)), value
