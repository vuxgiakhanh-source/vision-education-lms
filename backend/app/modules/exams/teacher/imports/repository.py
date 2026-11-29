from typing import cast

from sqlalchemy import select
from sqlalchemy.orm import Session, SessionTransaction

from app.models.exam_source import ExamSourceFile


class ExamImportRepository:
    def __init__(self, db: Session) -> None:
        self.db = db

    def transaction(self) -> SessionTransaction:
        return self.db.begin()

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
