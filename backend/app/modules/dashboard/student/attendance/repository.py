from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.classroom import Class
from app.models.schedule import ClassSession, SessionAbsence, SessionAttendance


class StudentAttendanceRepository:
    def __init__(self, db: Session):
        self.db = db

    def transaction(self):
        return self.db.begin()

    def get_class_name(self, class_id: int) -> str | None:
        return self.db.scalar(select(Class.name).where(Class.id == class_id))

    def get_present_lesson(self, student_id: int, now: datetime) -> ClassSession | None:
        query = (
            select(ClassSession)
            .join(SessionAttendance, SessionAttendance.session_id == ClassSession.id)
            .where(SessionAttendance.student_id == student_id, ClassSession.status == "scheduled",
                   ClassSession.starts_at <= now, ClassSession.ends_at > now)
            .order_by(ClassSession.starts_at, ClassSession.id)
            .limit(1)
        )
        return self.db.scalar(query)

    def lock_lesson(self, session_id: int) -> ClassSession | None:
        return self.db.scalar(select(ClassSession).where(ClassSession.id == session_id).with_for_update())

    def get_roster_entry(self, session_id: int, student_id: int) -> SessionAbsence | None:
        return self.db.get(SessionAbsence, (session_id, student_id))

    def record_presence(self, session_id: int, student_id: int, pending_entry: SessionAbsence | None) -> None:
        if pending_entry is not None:
            self.db.delete(pending_entry)
        self.db.add(SessionAttendance(session_id=session_id, student_id=student_id))
