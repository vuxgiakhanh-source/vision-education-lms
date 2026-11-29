"""Dọn tệp đề gốc không còn dùng.

Tệp được ghi lên đĩa TRƯỚC khi có dòng exam_source_files, nên có thể sót tệp khi INSERT lỗi hoặc máy chủ dừng giữa
chừng. Giáo viên bấm "Bỏ tệp" cũng không xóa gì trên máy chủ. Script này:
  1. Xóa tệp trên đĩa không có dòng exam_source_files, cũ hơn --grace-hours (mặc định 24 giờ, để không đụng lượt
     tải đang chạy), cùng thư mục tạm còn sót của lượt tải dở.
  2. Nếu đặt --unused-days N: xóa tệp đề đã tải hơn N ngày mà chưa có đề hoặc kỳ thi nháp nào dùng,
     gồm dòng exam_source_files, các exam_import_jobs của nó và tệp trên đĩa.

Mặc định chỉ in việc sẽ làm. Thêm --apply để xóa thật:
    cd backend && python -m scripts.cleanup_exam_sources --unused-days 30 --apply
"""

import argparse
import shutil
import time
from datetime import timedelta
from pathlib import Path

from sqlalchemy import delete, select

from app.core.clock import center_local_now
from app.core.config import settings
from app.core.logger import logger
from app.database.database import get_session_factory
from app.models.exam import Exam
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamImportJob, ExamSourceFile

SOURCE_SUFFIXES = {".pdf", ".docx"}


def _old(path: Path, grace_seconds: float) -> bool:
    return time.time() - path.stat().st_mtime > grace_seconds


def orphan_files(root: Path, known: set[str], grace_seconds: float) -> list[Path]:
    """Tệp đề và thư mục tạm dưới <root>/<owner_id>/ không có dòng trong DB và đã cũ."""
    found: list[Path] = []
    if not root.is_dir():
        return found
    for owner_dir in root.iterdir():
        if not owner_dir.is_dir() or not owner_dir.name.isdigit():
            continue
        for entry in owner_dir.iterdir():
            relative = entry.relative_to(root).as_posix()
            if entry.is_dir():
                if entry.name.startswith("tmp") and _old(entry, grace_seconds):
                    found.append(entry)
            elif entry.suffix in SOURCE_SUFFIXES and relative not in known and _old(entry, grace_seconds):
                found.append(entry)
    return found


def main() -> int:
    parser = argparse.ArgumentParser(description="Dọn tệp đề gốc không còn dùng.")
    parser.add_argument("--grace-hours", type=float, default=24, help="chỉ xóa tệp mồ côi cũ hơn số giờ này")
    parser.add_argument("--unused-days", type=int, default=0, help="xóa tệp đề chưa đề nào dùng sau N ngày (0 = tắt)")
    parser.add_argument("--apply", action="store_true", help="xóa thật; mặc định chỉ in")
    args = parser.parse_args()
    root = Path(settings.exam_source_storage_root)

    with get_session_factory()() as db:
        unused: list[ExamSourceFile] = []
        if args.unused_days > 0:
            cutoff = center_local_now() - timedelta(days=args.unused_days)
            used = select(ExamPaper.source_file_id).where(ExamPaper.source_file_id.is_not(None)).union(
                select(Exam.source_file_id).where(Exam.source_file_id.is_not(None))
            )
            candidates = select(ExamSourceFile).where(ExamSourceFile.created_at < cutoff, ExamSourceFile.id.not_in(used))
            if args.apply:
                candidates = candidates.with_for_update(skip_locked=True)
            unused = list(db.scalars(candidates))
        for source in unused:
            logger.info("Tệp đề chưa dùng sau {} ngày: #{} {}", args.unused_days, source.id, source.storage_path)
        if args.apply and unused:
            ids = [source.id for source in unused]
            db.execute(delete(ExamImportJob).where(ExamImportJob.source_file_id.in_(ids)))
            db.execute(delete(ExamSourceFile).where(ExamSourceFile.id.in_(ids)))
            db.commit()  # xóa dòng trước, tệp sau: lỗi giữa chừng chỉ để lại tệp mồ côi, lần chạy sau dọn tiếp
        known = set(db.scalars(select(ExamSourceFile.storage_path)))
        db.rollback()

    orphans = orphan_files(root, known, args.grace_hours * 3600)
    for path in orphans:
        logger.info("Tệp không có trong DB: {}", path)
        if args.apply:
            shutil.rmtree(path) if path.is_dir() else path.unlink(missing_ok=True)
    action = "Đã xóa" if args.apply else "Sẽ xóa (chạy lại với --apply)"
    logger.info("{} {} tệp đề chưa dùng và {} tệp mồ côi.", action, len(unused), len(orphans))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
