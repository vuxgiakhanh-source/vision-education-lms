from collections import Counter, defaultdict
from decimal import Decimal

from app.core import clock
from app.core.system_settings import options
from app.modules.classes.teacher.attendance.repository import TeacherAttendanceRepository
from app.modules.classes.teacher.attendance.service import TeacherAttendanceService
from app.modules.schedule.student.temporary_transfers.repository import TemporaryTransferRepository
from app.models.user import student_phone
from app.modules.students.teacher.directory.repository import StudentDirectoryRepository
from app.modules.classes.teacher.reports.service import average, paper_result
from .repository import ArchiveRepository
from .schemas import ArchivedClass, ArchivedStudent


def rate(present, total):
    return round(100 * present / total, 1) if total else None


class ArchiveService:
    def __init__(self, repository: ArchiveRepository):
        self.repo = repository

    def former_students(self, *, admin):
        with self.repo.transaction():
            can_unlock = admin or options(self.repo.db).teacher_rights.manage
            rows = StudentDirectoryRepository(self.repo.db).directory(clock.center_local_now())
            return [dict(id=r["id"], name=r["full_name"], phone=r["phone_number"], grade=r["grade"],
                         locked=not r["is_active"], can_unlock=can_unlock, withdrawn=r["withdrawn_at"] is not None, finished=r["finished"],
                         current=r["classroom"], version=r["access_version"], enrollment_version=r["enrollment_version"])
                    for r in rows if not r["is_active"] or r["withdrawn_at"] or r["finished"]]

    def list_classes(self, teacher_id):
        now = clock.center_local_now()
        with self.repo.transaction():
            classes = {row.id: row for row in self.repo.classes(now)}
            if not classes:
                return []
            ids = list(classes)
            sessions = list(self.repo.sessions(ids, now))
            lessons = Counter(row.class_id for row in sessions)
            pupils = defaultdict(dict)
            final = defaultdict(set)
            for row in self.repo.enrollments(ids):
                end = classes[row.class_id].end
                # An explicit close decision can share the enrollment timestamp (DATETIME seconds).
                empty = row.ends_at is not None and row.ends_at <= row.starts_at
                if row.starts_at > end or (empty and not row.exit_kind):
                    continue
                group = pupils[row.class_id]
                if row.student_id not in group:
                    group[row.student_id] = ArchivedStudent(
                        id=row.student_id, name=row.full_name, phone=student_phone(row.phone_number),
                        score=None, attendance=None)
                if row.ends_at is None or row.ends_at >= end:
                    final[row.class_id].add(row.student_id)
            counts, present = Counter(), Counter()
            attendance = TeacherAttendanceService(
                TeacherAttendanceRepository(self.repo.db), TemporaryTransferRepository(self.repo.db))
            for key, attended in attendance.archive_results(sessions, now):
                counts[key] += 1
                present[key] += attended
            scores = defaultdict(dict)
            for row in self.repo.scores(ids, teacher_id, now):
                student = pupils[row.class_id].get(row.student_id)
                if student is None:
                    continue
                result = paper_result(row, now)
                if result.score is not None:
                    scores[row.class_id, row.student_id][row.id] = result.score
        output = []
        for cid, group in classes.items():
            students = list(pupils[cid].values())
            attended = total = 0
            averages = []
            for student in students:
                key = cid, student.id
                student.score = average(scores[key].values())
                if student.score is not None:
                    values = scores[key].values()
                    averages.append(sum(values, Decimal(0)) / len(values))
                student.attendance = rate(present[key], counts[key])
                attended += present[key]
                total += counts[key]
            output.append(ArchivedClass(
                id=cid, name=group.name, grade=group.grade, start=group.starts_at.date(), end=group.end.date(),
                size=len(final[cid]),
                lessons=lessons[cid], score=average(averages), attendance=rate(attended, total), students=students))
        return output
