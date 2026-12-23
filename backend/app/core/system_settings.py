from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.models.admin import AdminSettings


class Form(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Rights(Form):
    accounts: bool = False
    manage: bool = False
    journal: bool = False

    @model_validator(mode="after")
    def valid(self):
        if self.manage and not self.accounts:
            raise ValueError("Cần quyền xem tài khoản trước khi cấp quyền hỗ trợ.")
        return self


class Options(Form):
    name: str = Field(default="Vision Education", min_length=1, max_length=80)
    teacher: str = Field(default="", max_length=80)
    contact: str = Field(default="", max_length=100)
    address: str = Field(default="", max_length=180)
    student_days: int = Field(default=7, ge=1, le=30)
    staff_hours: int = Field(default=12, ge=1, le=24)
    sessions: int = Field(default=0, ge=0, le=20)
    maintenance: bool = False
    notice: str = Field(default="", max_length=300)
    start: datetime | None = None
    end: datetime | None = None
    material_mb: int = Field(default=50, ge=1, le=50)
    exam_mb: int = Field(default=50, ge=1, le=50)
    cpu: int = Field(default=90, ge=1, le=100)
    memory: int = Field(default=90, ge=1, le=100)
    disk: int = Field(default=85, ge=1, le=100)
    latency: int = Field(default=1500, ge=10, le=60000)
    errors: int = Field(default=5, ge=1, le=100)
    sweeper: int = Field(default=180, ge=60, le=3600)
    teacher_rights: Rights = Rights(accounts=True, manage=True)
    assistant_rights: Rights = Rights(accounts=True, manage=True)

    @model_validator(mode="after")
    def validate_times(self):
        # Ignore both legacy journal flags, including on settings updates.
        self.teacher_rights.journal = False
        self.assistant_rights.journal = False
        if any(t and t.tzinfo for t in (self.start, self.end)):
            raise ValueError("Dùng giờ Việt Nam.")
        if self.maintenance and not (self.notice and self.start and self.end):
            raise ValueError("Cần nội dung và thời gian thông báo.")
        if self.start and self.end and self.end <= self.start:
            raise ValueError("Giờ kết thúc phải sau giờ bắt đầu.")
        return self


def options(db):
    row = db.get(AdminSettings, 1)
    return Options.model_validate(row.data) if row else Options()
