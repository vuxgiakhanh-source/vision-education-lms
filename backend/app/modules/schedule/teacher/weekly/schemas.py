from datetime import date

from pydantic import BaseModel

from app.modules.sessions.teacher.schemas import TeachingSessionResponse


class TeacherWeeklyScheduleResponse(BaseModel):
    week_start: date
    sessions: list[TeachingSessionResponse]
