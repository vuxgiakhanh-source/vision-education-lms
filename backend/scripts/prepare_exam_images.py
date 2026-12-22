"""Chuẩn bị ảnh cho một kỳ thi Word: python -m scripts.prepare_exam_images EXAM_ID."""

import argparse
import sys

from sqlalchemy import select

from app.core.config import settings
from app.database.database import SessionLocal
from app.models.exam import Exam
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamSourceFile
from app.modules.exams.source_files.docx_images import (
    paper_image_references,
    read_docx_image,
)
from app.modules.exams.source_files.exceptions import (
    OfficeConverterError,
    SourceFileNotFoundError,
    SourceFileReadError,
)
from app.modules.exams.source_files.libreoffice import derived_root
from app.modules.exams.source_files.repository import resolve_owned_file


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exam_id", type=int)
    args = parser.parse_args()
    with SessionLocal() as db:
        row = db.execute(
            select(ExamPaper.structure, ExamSourceFile.owner_id, ExamSourceFile.storage_path)
            .select_from(Exam).join(ExamPaper, ExamPaper.id == Exam.paper_id)
            .join(ExamSourceFile, ExamSourceFile.id == ExamPaper.source_file_id)
            .where(Exam.id == args.exam_id, ExamSourceFile.kind == "docx")
        ).one_or_none()
    if row is None:
        parser.exit(1, "Kỳ thi chưa gắn đề Word.\n")
    root = settings.exam_source_storage_root
    source = resolve_owned_file(root, row.owner_id, row.storage_path)
    if source is None:
        parser.exit(1, "Không tìm thấy tệp Word gốc.\n")
    references = paper_image_references(row.structure)
    for ref in sorted(references):
        try:
            read_docx_image(source, ref, derived_root(root))
        except (OfficeConverterError, SourceFileReadError, SourceFileNotFoundError) as error:
            parser.exit(1, f"{ref}: {error}\n")
    print(f"Kỳ thi {args.exam_id}: đã chuẩn bị {len(references)} ảnh.")
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    raise SystemExit(main())
