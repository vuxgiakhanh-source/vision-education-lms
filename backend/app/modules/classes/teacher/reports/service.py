from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal

from app.core.clock import center_local_now
from app.modules.students.teacher.results.service import rounded


def average(scores):
    return rounded(sum(scores, Decimal(0)) / len(scores)) if scores else None


def paper_result(paper, now):
    if paper.id < 0:
        return "scored", paper.score
    score = None
    if paper.submitted_at is None:
        status = 'in_progress' if paper.status else 'open'
        if paper.closes_at <= now:
            status = 'missing'
    elif paper.score is not None and paper.max_score and paper.max_score > 0:
        score = paper.score * 10 / paper.max_score
        status = 'scored'
    else:
        status = 'ungraded'
    return status, score


class ReportService:
    def __init__(self, repository, attendance):
        self.repo = repository
        self.attendance = attendance

    def get(self, teacher_id, month, class_id):
        now = center_local_now()
        year, number = map(int, month.split("-"))
        start = datetime(year, number, 1)
        end = datetime(year + number // 12, number % 12 + 1, 1)
        months = [start]
        for _ in range(4):
            months.insert(0, (months[0] - timedelta(days=1)).replace(day=1))
        classroom = self.repo.classroom(class_id)
        if classroom is None:
            return None
        members = self.repo.members(months[0], end, class_id)
        papers = self.repo.exams(teacher_id, months[0], min(now + timedelta(microseconds=1), end), class_id)
        exams = {}
        cells = defaultdict(list)
        trend = []
        periods = []
        for date, until in zip(months, months[1:] + [end]):
            rows = {}
            for member in members:
                if member.starts_at >= until or (member.ends_at and member.ends_at <= date):
                    continue
                rows[member.student_id] = dict(id=member.student_id, name=member.full_name,
                    birthDate=member.date_of_birth, classroom=classroom.name,
                    present=0, absent=0, missing=0)
            scores = defaultdict(list)
            for paper in papers:
                if not date <= paper.opens_at < until or paper.student_id not in rows:
                    continue
                status, score = paper_result(paper, now)
                if status == 'missing':
                    rows[paper.student_id]['missing'] += 1
                if score is not None:
                    scores[paper.student_id].append(score)
                if date == start:
                    exams[paper.id] = dict(id=paper.id, title=paper.title, opens_at=paper.opens_at, closes_at=paper.closes_at)
                    cells[paper.student_id].append(dict(exam_id=paper.id, status=status,
                                                        score=rounded(score) if score is not None else None))
            means = [sum(values) / len(values) for values in scores.values()]
            trend.append(dict(month=date.strftime('%Y-%m'), score=average(means)))
            if date < months[-2]:
                continue
            report = self.attendance.month_report(class_id, date.year, date.month, include_notes=False)
            for student in report.students:
                row = rows.get(student.student_id)
                if row:
                    for cell in student.cells.values():
                        if cell.status in ('present', 'absent'):
                            row[cell.status] += 1
            for sid, row in rows.items():
                row['score'] = average(scores[sid])
            periods.append(dict(students=list(rows.values())))
        return dict(exams=list(exams.values()), cells=dict(cells), trend=trend, current=periods[1], previous=periods[0])


    def export_data(self, teacher_id, class_id, month, session_id, sections):
        classroom = self.repo.classroom(class_id)
        if classroom is None:
            return None
        year, number = map(int, month.split('-'))
        start = datetime(year, number, 1)
        end = datetime(year + number // 12, number % 12 + 1, 1)
        lessons = self.repo.lessons(class_id, start, end, session_id)
        period = start.strftime('%m/%Y')
        if session_id is not None:
            if not lessons:
                return None
            start, end = lessons[0].starts_at, lessons[0].ends_at
            period = f'{start:%d/%m/%Y %H:%M} – {end:%H:%M}'
        tables = []
        if 'grades' in sections:
            members = {m.student_id: m.full_name for m in self.repo.members(start, end, class_id)}
            scores = defaultdict(list)
            details = []
            now = center_local_now()
            labels = {'open': 'Chưa làm', 'missing': 'Không nộp', 'in_progress': 'Đang làm', 'ungraded': 'Chờ chấm'}
            for paper in self.repo.exams(teacher_id, start, min(now + timedelta(microseconds=1), end), class_id, session_id):
                sid = paper.student_id
                if sid not in members:
                    continue
                status, value = paper_result(paper, now)
                if value is not None:
                    scores[sid].append(value)
                details.append([f'HS{sid}', members[sid], paper.title, rounded(value) if value is not None else labels[status]])
            tables.append(('Điểm trung bình', ['Mã HS', 'Học sinh', 'Bài có điểm', 'Điểm TB / 10'],
                           [[f'HS{sid}', name, len(scores[sid]), average(scores[sid])] for sid, name in members.items()]))
            tables.append(('Điểm số', ['Mã HS', 'Học sinh', 'Bài thi', 'Kết quả / 10'], details))
        if 'attendance' in sections or 'notes' in sections:
            marks, notes = [], []
            labels = {'present': 'Có mặt', 'absent': 'Vắng', 'moved': 'Đổi buổi', 'unmarked': 'Chưa điểm danh'}
            # Notes also belong to visiting students, even though they do not count towards this class.
            by_session = defaultdict(list)
            if 'notes' in sections and lessons:
                for row in self.repo.student_notes([lesson.id for lesson in lessons]):
                    by_session[row.session_id].append(row)
            register = (self.attendance.month_report(class_id, start.year, start.month, include_notes=False)
                        if 'attendance' in sections and lessons else None)
            for lesson in lessons:
                when = lesson.starts_at.strftime('%d/%m %H:%M')
                if lesson.attendance_note:
                    notes.append([when, '—', 'Cả lớp', lesson.attendance_note])
                for row in by_session[lesson.id]:
                    notes.append([when, f'HS{row.student_id}', row.full_name, row.note])
                if register is None:
                    continue
                for student in register.students:
                    cell = student.cells.get(lesson.id)
                    if cell is None:
                        continue
                    key = [when, f'HS{student.student_id}', student.full_name]
                    marks.append([*key, labels[cell.status]])
            columns = ['Buổi học', 'Mã HS', 'Học sinh']
            if 'attendance' in sections:
                tables.append(('Điểm danh', [*columns, 'Trạng thái'], marks))
            if 'notes' in sections:
                tables.append(('Ghi chú', [*columns, 'Nội dung'], notes))
        return f'{classroom.name} · Khối {classroom.grade} · {period}', tables

    def session_grades(self, teacher_id, class_id, session_id):
        lessons = self.repo.lessons(class_id, None, None, session_id)
        if not lessons:
            return None
        lesson = lessons[0]
        start, end = lesson.starts_at, lesson.ends_at
        now = center_local_now()
        members = {row.student_id: row for row in self.repo.members(start, end, class_id)}
        exams, cells, scores = {}, defaultdict(list), defaultdict(list)
        for paper in self.repo.exams(teacher_id, start, min(end, now + timedelta(microseconds=1)), class_id, session_id):
            if paper.student_id not in members:
                continue
            status, score = paper_result(paper, now)
            if score is not None:
                scores[paper.student_id].append(score)
            exams[paper.id] = dict(id=paper.id, title=paper.title, opens_at=paper.opens_at, closes_at=paper.closes_at)
            cells[paper.student_id].append(dict(exam_id=paper.id, status=status,
                                                score=rounded(score) if score is not None else None))
        rows = [dict(id=sid, name=member.full_name, birthDate=member.date_of_birth, score=average(scores[sid]))
                for sid, member in members.items()]
        return dict(exams=list(exams.values()), cells=dict(cells), current=dict(students=rows))

    def export_all(self, teacher_id, month, week, sections, class_ids=None):
        combined = {}
        for classroom, lesson in self.repo.export_targets(week, int(month[:4]), class_ids):
            result = self.export_data(teacher_id, classroom.id, month, lesson.id if lesson else None, sections)
            if result is None:
                continue
            label = f'{classroom.name} · Khối {classroom.grade}'
            if lesson:
                label += f' · {lesson.starts_at:%d/%m/%Y %H:%M}'
            for name, columns, rows in result[1]:
                table = combined.setdefault(name, (name, ['Lớp', *columns], []))
                table[2].extend([label, *row] for row in rows)
        if not combined:
            return None
        period = f'Tuần {week} · {month[:4]}' if week else datetime.strptime(month, '%Y-%m').strftime('%m/%Y')
        scope = 'Tất cả lớp học' if class_ids is None else f'{len(class_ids)} lớp đã chọn'
        return f'{scope} · {period}', list(combined.values())
