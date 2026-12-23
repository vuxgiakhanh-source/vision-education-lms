from datetime import datetime

from pydantic import BaseModel


class UpcomingSessionResponse(BaseModel):
    class_name: str
    grade: int
    topic: str
    starts_at: datetime
    ends_at: datetime
