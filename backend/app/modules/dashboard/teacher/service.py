from datetime import timedelta
from hashlib import sha256

from app.core import clock
from app.modules.finance.teacher.repository import TuitionRepository
from app.modules.finance.teacher.service import TuitionService
from app.modules.students.teacher.attention import reminder_key

from .repository import DashboardRepository
from .schemas import AttendanceTask, AttentionSummary, MaterialTask, StudentAlert, TeacherTasks


def reminder_topics(teacher_id, row):
    # Keep each episode's delivery key in the private notice itself (topic is VARCHAR(32)).
    topics = []
    attendance = row["attendance"]
    for kind, episode in (("s", row["score_episode"]), ("a", attendance and attendance.absence_episode)):
        if episode is not None:
            topics.append(reminder_key(teacher_id, row["id"], kind, episode))
    return topics


def version(topics):
    return sha256("|".join(topics).encode()).hexdigest()


class DashboardService:
    def __init__(self, repository: DashboardRepository):
        self.repository = repository

    def attention(self, teacher_id, students):
        flagged = [row for row in students if row["needs_attention"]]
        sent = self.repository.sent([row["id"] for row in flagged])
        items = []
        for row in flagged:
            group = ("Đã nghỉ học" if row["withdrawn_at"] else row["classroom"]
                     or ("Đã học xong" if row["finished"] else "Chưa xếp lớp"))
            topics = reminder_topics(teacher_id, row)
            items.append(StudentAlert(
                id=row["id"], name=row["full_name"], group=group, score_warning=row["score_warning"],
                absence_warning=bool(row["attendance"] and row["attendance"].absence_warning),
                reminded=all((row["id"], topic) in sent for topic in topics), version=version(topics),
            ))
        return AttentionSummary(total=len(items), students=items)

    def remind(self, teacher_id, uid, expected, directory):
        if not self.repository.lock_recipient(uid):
            return False
        row = next((r for r in directory.directory(teacher_id) if r["id"] == uid), None)
        if not row or not row["needs_attention"]:
            return False
        topics = reminder_topics(teacher_id, row)
        if version(topics) != expected:
            return False
        sent = self.repository.sent([uid], lock=True)
        self.repository.deliver(uid, [t for t in topics if (uid, t) not in sent], clock.center_local_now())
        return True

    def tasks(self, teacher_id, *, include_finance=True, assistant=None):
        now = clock.center_local_now()
        period = (now.date().replace(day=1) - timedelta(days=1)).replace(day=1)
        charges = TuitionService(TuitionRepository(self.repository.db)).monthly_charges(teacher_id, period) if include_finance else []
        unpaid = {r["student_id"] for r in charges if not r["missing"] and r["paid"] < r["amount"]}
        materials = {}
        for sid, grade, week, start in self.repository.missing_materials(now, assistant):
            materials.setdefault((grade, week), MaterialTask(session_id=sid, grade=grade, week=week, date=start.date()))
        attendance = [AttendanceTask(session_id=sid, class_name=name, grade=grade, date=start.date())
                      for sid, name, grade, start in self.repository.sessions_without_presence(now, assistant)]
        return TeacherTasks(attendance=attendance, materials=list(materials.values()),
                            period=period.strftime("%Y-%m"), unpaid=len(unpaid) if include_finance else None)
