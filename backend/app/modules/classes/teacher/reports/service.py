from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal

from app.core.clock import center_local_now
from app.modules.exams.domain.result import ExamResult, exam_result
from app.modules.students.teacher.results.service import rounded

TREND_MONTHS = 5
RESULT_LABELS = {
    "open": "Chưa làm", "missing": "Không nộp", "in_progress": "Đang làm", "ungraded": "Chờ chấm",
}
ATTENDANCE_LABELS = {"present": "Có mặt", "absent": "Vắng", "moved": "Đổi buổi", "unmarked": "Chưa điểm danh"}


def average(scores):
    return rounded(sum(scores, Decimal(0)) / len(scores)) if scores else None


def month_bounds(month: str) -> tuple[datetime, datetime]:
    year, number = map(int, month.split("-"))
    return datetime(year, number, 1), datetime(year + number // 12, number % 12 + 1, 1)


def paper_result(paper, now) -> ExamResult:
    if paper.id < 0:  # Bài trên phiếu nhập điểm đã chốt, sẵn thang 10.
        return ExamResult("scored", paper.score)
    return exam_result(
        attempt_status=paper.status, submitted_at=paper.submitted_at, score=paper.score, max_score=paper.max_score,
        closes_at=paper.closes_at, must_take=bool(paper.must_take), now=now,
    )


def exam_column(paper) -> dict:
    return dict(id=paper.id, title=paper.title, opens_at=paper.opens_at, closes_at=paper.closes_at)


def grade_cell(paper, result: ExamResult) -> dict:
    return dict(exam_id=paper.id, status=result.status,
                score=rounded(result.score) if result.score is not None else None)


class ReportService:
    def __init__(self, repository, attendance):
        self.repo = repository
        self.attendance = attendance

    def get(self, teacher_id, month, class_id, *, summary=False):
        """Báo cáo tháng của lớp, kèm tháng liền trước để so sánh và xu hướng điểm 5 tháng."""
        now = center_local_now()
        start, end = month_bounds(month)
        months = [start]
        while len(months) < TREND_MONTHS:
            months.insert(0, (months[0] - timedelta(days=1)).replace(day=1))
        classroom = self.repo.classroom(class_id)
        if classroom is None:
            return None
        members = self.repo.members(months[0], end, class_id)
        papers = [(paper, paper_result(paper, now))
                  for paper in self.repo.exams(teacher_id, months[0], self._opened_until(now, end), class_id,
                                               summary_at=now if summary else None)]

        trend, periods = [], []
        for first, until in zip(months, months[1:] + [end]):
            rows = self._member_rows(classroom, members, first, until)
            taken = [(paper, result) for paper, result in papers
                     if first <= paper.opens_at < until and paper.student_id in rows]
            scores = defaultdict(list)
            for paper, result in taken:
                rows[paper.student_id]["missing"] += result.status == "missing"
                if result.score is not None:
                    scores[paper.student_id].append(result.score)
            # Trung bình của lớp là trung bình của từng em, em có nhiều bài không kéo lệch cả lớp.
            trend.append(dict(month=first.strftime("%Y-%m"),
                              score=average([sum(values) / len(values) for values in scores.values()])))
            if first < months[-2]:
                continue
            self._count_attendance(class_id, first, rows)
            for student_id, row in rows.items():
                row["score"] = average(scores[student_id])
            periods.append(dict(students=list(rows.values())))

        previous, current = periods
        if summary:
            return dict(trend=trend, current=current, previous=previous)
        exams, cells = {}, defaultdict(list)
        for paper, result in taken:  # Tháng cuối cùng trong vòng lặp là tháng đang xem.
            exams[paper.id] = exam_column(paper)
            cells[paper.student_id].append(grade_cell(paper, result))
        return dict(exams=list(exams.values()), cells=dict(cells), trend=trend, current=current, previous=previous)

    @staticmethod
    def _opened_until(now, end):
        """Chỉ lấy bài đã mở, kể cả bài mở đúng lúc này."""
        return min(now + timedelta(microseconds=1), end)

    @staticmethod
    def _member_rows(classroom, members, start, end) -> dict[int, dict]:
        return {
            member.student_id: dict(
                id=member.student_id, name=member.full_name, birthDate=member.date_of_birth, classroom=classroom.name,
                present=0, absent=0, missing=0,
            )
            for member in members
            if member.starts_at < end and (member.ends_at is None or member.ends_at > start)
        }

    def _count_attendance(self, class_id, month, rows) -> None:
        report = self.attendance.month_report(class_id, month.year, month.month, include_notes=False)
        for student in report.students:
            row = rows.get(student.student_id)
            if row is None:
                continue
            for cell in student.cells.values():
                if cell.result in ("present", "absent"):
                    row[cell.result] += 1

    def session_grades(self, teacher_id, class_id, session_id):
        lessons = self.repo.lessons(class_id, None, None, session_id)
        if not lessons:
            return None
        start, end = lessons[0].starts_at, lessons[0].ends_at
        now = center_local_now()
        members = {row.student_id: row for row in self.repo.members(start, end, class_id)}
        exams, cells, scores = {}, defaultdict(list), defaultdict(list)
        for paper in self.repo.exams(teacher_id, start, self._opened_until(now, end), class_id, session_id):
            if paper.student_id not in members:
                continue
            result = paper_result(paper, now)
            if result.score is not None:
                scores[paper.student_id].append(result.score)
            exams[paper.id] = exam_column(paper)
            cells[paper.student_id].append(grade_cell(paper, result))
        rows = [dict(id=student_id, name=member.full_name, birthDate=member.date_of_birth,
                     score=average(scores[student_id])) for student_id, member in members.items()]
        return dict(exams=list(exams.values()), cells=dict(cells), current=dict(students=rows))

    def export_data(self, teacher_id, class_id, month, session_id, sections):
        classroom = self.repo.classroom(class_id)
        if classroom is None:
            return None
        start, end = month_bounds(month)
        lessons = self.repo.lessons(class_id, start, end, session_id)
        period = start.strftime("%m/%Y")
        if session_id is not None:
            if not lessons:
                return None
            start, end = lessons[0].starts_at, lessons[0].ends_at
            period = f"{start:%d/%m/%Y %H:%M} – {end:%H:%M}"
        tables = []
        if "grades" in sections:
            tables += self._grade_tables(teacher_id, class_id, session_id, start, end)
        if "attendance" in sections:
            tables.append(self._attendance_table(class_id, start, lessons))
        if "notes" in sections:
            tables.append(self._note_table(lessons))
        return f"{classroom.name} · Khối {classroom.grade} · {period}", tables

    def _grade_tables(self, teacher_id, class_id, session_id, start, end):
        members = {row.student_id: row.full_name for row in self.repo.members(start, end, class_id)}
        scores, details = defaultdict(list), []
        now = center_local_now()
        for paper in self.repo.exams(teacher_id, start, self._opened_until(now, end), class_id, session_id):
            student_id = paper.student_id
            if student_id not in members:
                continue
            result = paper_result(paper, now)
            if result.score is not None:
                scores[student_id].append(result.score)
            details.append([f"HS{student_id}", members[student_id], paper.title,
                            rounded(result.score) if result.status == "scored" else RESULT_LABELS[result.status]])
        averages = [[f"HS{student_id}", name, len(scores[student_id]), average(scores[student_id])]
                    for student_id, name in members.items()]
        return [
            ("Điểm trung bình", ["Mã HS", "Học sinh", "Bài tính điểm", "Điểm TB / 10"], averages),
            ("Điểm số", ["Mã HS", "Học sinh", "Bài thi", "Kết quả / 10"], details),
        ]

    def _attendance_table(self, class_id, start, lessons):
        rows = []
        if lessons:
            register = self.attendance.month_report(class_id, start.year, start.month, include_notes=False)
            for lesson in lessons:
                for student in register.students:
                    cell = student.cells.get(lesson.id)
                    if cell is None:
                        continue
                    label = ATTENDANCE_LABELS[cell.status]
                    if cell.moved_result:
                        label += f" · {ATTENDANCE_LABELS[cell.moved_result]}"
                    elif cell.awaiting_makeup:
                        label += " · Vắng, chưa học bù"
                    rows.append([f"{lesson.starts_at:%d/%m/%Y %H:%M}", f"HS{student.student_id}", student.full_name, label])
        return "Điểm danh", ["Buổi học", "Mã HS", "Học sinh", "Trạng thái"], rows

    def _note_table(self, lessons):
        # Ghi chú của em lớp khác sang học cũng thuộc buổi này, dù em không tính vào lớp.
        by_session = defaultdict(list)
        if lessons:
            for row in self.repo.student_notes([lesson.id for lesson in lessons]):
                by_session[row.session_id].append(row)
        rows = []
        for lesson in lessons:
            when = f"{lesson.starts_at:%d/%m/%Y %H:%M}"
            if lesson.attendance_note:
                rows.append([when, "—", "Cả lớp", lesson.attendance_note])
            rows += [[when, f"HS{row.student_id}", row.full_name, row.note] for row in by_session[lesson.id]]
        return "Ghi chú", ["Buổi học", "Mã HS", "Học sinh", "Nội dung"], rows

    def export_all(self, teacher_id, month, week, sections, class_ids=None):
        combined = {}
        for classroom, lesson in self.repo.export_targets(week, int(month[:4]), class_ids):
            result = self.export_data(teacher_id, classroom.id, month, lesson.id if lesson else None, sections)
            if result is None:
                continue
            label = f"{classroom.name} · Khối {classroom.grade}"
            if lesson:
                label += f" · {lesson.starts_at:%d/%m/%Y %H:%M}"
            for name, columns, rows in result[1]:
                table = combined.setdefault(name, (name, ["Lớp", *columns], []))
                table[2].extend([label, *row] for row in rows)
        if not combined:
            return None
        period = f"Buổi {week} · {month[:4]}" if week else month_bounds(month)[0].strftime("%m/%Y")
        scope = "Tất cả lớp học" if class_ids is None else f"{len(class_ids)} lớp đã chọn"
        return f"{scope} · {period}", list(combined.values())
