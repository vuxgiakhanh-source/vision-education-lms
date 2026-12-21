from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError

from app.core.dependencies import require_student_access, require_teacher_access
from app.database.database import DbSession
from app.models.practice import PracticeCalendar

router = APIRouter()


class Calendar(BaseModel):
    version: int = Field(ge=0)
    boundaries: tuple[str, str, str, str]

    @model_validator(mode="after")
    def ordered(self):
        # Use a non-leap year for a repeatable schedule. End dates are inclusive.
        dates = [datetime.strptime("2001-" + value, "%Y-%m-%d") for value in self.boundaries]
        if any(day.strftime("%m-%d") != value for day, value in zip(dates, self.boundaries)):
            raise ValueError("Ngày phải theo mẫu MM-DD.")
        a, b, c, d = [(day - dates[0]).days % 365 for day in dates]
        if not a <= b < c <= d:
            raise ValueError("Hai học kỳ không được trùng nhau hoặc đảo thứ tự.")
        return self


@router.get("/student/practice/calendar", dependencies=[Depends(require_student_access)])
@router.get("/teacher/practice/calendar", dependencies=[Depends(require_teacher_access)])
def get_calendar(db: DbSession, response: Response) -> Calendar:
    response.headers["Cache-Control"] = "private, no-store"
    row = db.get(PracticeCalendar, 1)
    if row is None:
        return Calendar(version=0, boundaries=("09-01", "12-31", "01-01", "05-31"))
    return Calendar.model_validate(row, from_attributes=True)


@router.put("/teacher/practice/calendar", dependencies=[Depends(require_teacher_access)])
def update_calendar(request: Calendar, db: DbSession) -> Calendar:
    version = request.version + 1
    conflict = "Lịch đã thay đổi. Đóng và mở lại để xem lịch mới."
    try:
        if request.version == 0:
            db.add(PracticeCalendar(id=1, version=version, boundaries=request.boundaries))
        else:
            result = db.execute(update(PracticeCalendar).where(
                PracticeCalendar.id == 1, PracticeCalendar.version == request.version
            ).values(version=version, boundaries=request.boundaries))
            if result.rowcount != 1:
                raise HTTPException(409, conflict)
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, conflict) from error
    return Calendar(version=version, boundaries=request.boundaries)
