from typing import cast

from app.models.exam_source import ExamSourceFile, ExamUploadWindow
from sqlalchemy import select
from sqlalchemy.dialects.mysql import insert as mysql_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session, SessionTransaction


class ExamImportRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

    def lock_upload_window(self, owner_id: int) -> ExamUploadWindow:
        # An upsert also serializes two simultaneous first uploads for this account.
        table = ExamUploadWindow.__table__
        if self.db.get_bind().dialect.name == "mysql":
            statement = mysql_insert(table).on_duplicate_key_update(owner_id=table.c.owner_id)
        else:
            statement = sqlite_insert(table).on_conflict_do_nothing(index_elements=["owner_id"])
        self.db.execute(statement.values(owner_id=owner_id, attempts=[]))
        return self.db.scalars(select(ExamUploadWindow).where(
            ExamUploadWindow.owner_id == owner_id
        ).with_for_update().execution_options(populate_existing=True)).one()

    def get_source_file_id(self, owner_id: int, checksum: str) -> int | None:
        statement = select(ExamSourceFile.id).where(
            ExamSourceFile.owner_id == owner_id,
            ExamSourceFile.sha256 == checksum,
        )
        return self.db.scalar(statement)

    def add_source_file(self, source_file: ExamSourceFile) -> int:
        self.db.add(source_file)
        self.db.flush()
        return cast(int, source_file.id)

    def find_source_path(self, owner_id: int, source_file_id: int, kind: str) -> str | None:
        with self.db.begin():
            return self.db.scalar(
                select(ExamSourceFile.storage_path).where(
                    ExamSourceFile.id == source_file_id,
                    ExamSourceFile.owner_id == owner_id,
                    ExamSourceFile.kind == kind,
                )
            )

    def find_source(self, owner_id: int, source_file_id: int):
        with self.db.begin():
            return self.db.execute(
                select(
                    ExamSourceFile.kind, ExamSourceFile.original_name,
                    ExamSourceFile.size_bytes, ExamSourceFile.storage_path,
                ).where(ExamSourceFile.id == source_file_id, ExamSourceFile.owner_id == owner_id)
            ).one_or_none()
