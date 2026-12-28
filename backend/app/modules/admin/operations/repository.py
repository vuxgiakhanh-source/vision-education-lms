from datetime import date, datetime, timezone
from pathlib import Path

from pydantic import BaseModel, NonNegativeInt
from sqlalchemy import func, select, text

from app.models.exam_source import ExamSourceFile
from app.models.material import GradeMaterial

from ..monitor.repository import host

REPORT = Path("/run/vision-report/report.json")


class Backup(BaseModel):
    at: float
    database: NonNegativeInt
    files: NonNegativeInt


class DailyBackup(Backup):
    complete: bool


class Release(BaseModel):
    version: int
    present: bool
    web: int
    api: int
    sweeper: int


class CleanupEvent(BaseModel):
    at: float
    removed: NonNegativeInt
    delta: int | None


class Cleanup(BaseModel):
    enabled: bool
    log: list[CleanupEvent]
    delta: int | None


class DiskGroups(BaseModel):
    software: NonNegativeInt
    cache: NonNegativeInt
    mysql: NonNegativeInt
    uploads: NonNegativeInt
    podman: NonNegativeInt
    volumes: NonNegativeInt
    backups: NonNegativeInt
    logs: NonNegativeInt
    releases: NonNegativeInt


class Report(BaseModel):
    groups: DiskGroups | None = None
    at: float
    backups: list[Backup]
    daily: list[DailyBackup] | None = None
    versions: list[Release]
    cleanup: Cleanup
    history: dict[date, NonNegativeInt]


def operations(db):
    try:
        report = Report.model_validate_json(REPORT.read_bytes())
    except (ValueError, OSError):
        report = None
    data = host()
    size = None
    if db.get_bind().dialect.name == "mysql":
        size = db.scalar(text("SELECT SUM(data_length + index_length) FROM information_schema.tables "
                              "WHERE table_schema = DATABASE()"))
    files = sum(db.scalar(select(func.sum(model.size_bytes))) or 0 for model in (GradeMaterial, ExamSourceFile))
    return dict(now=datetime.now(timezone.utc).timestamp(), database=int(size) if size is not None else None,
                files=files, used=data["used"], total=data["capacity"], report=report)
