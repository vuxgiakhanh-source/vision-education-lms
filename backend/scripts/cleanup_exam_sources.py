"""Dọn tệp đề gốc không còn dùng.

Tệp được ghi lên đĩa TRƯỚC khi có dòng exam_source_files, nên có thể sót tệp khi INSERT lỗi hoặc máy chủ dừng giữa
chừng. Giáo viên bấm "Bỏ tệp" cũng không xóa gì trên máy chủ. Script này:
  1. Xóa tệp trên đĩa không có dòng exam_source_files, cũ hơn --grace-hours (mặc định 24 giờ, để không đụng lượt
     tải đang chạy), cùng thư mục tạm còn sót của lượt tải dở.
  2. Nếu đặt --unused-days N: xóa tệp đề đã tải hơn N ngày mà chưa có đề hoặc kỳ thi nháp nào dùng,
     gồm dòng exam_source_files, các exam_import_jobs của nó và tệp trên đĩa.
  3. Xóa bản dựng từ tệp đề (<root>/_derived/<sha256>/: PDF xem trước, ảnh WMF/EMF đã đổi) khi không còn tệp đề
     nào có sha256 đó, cũ hơn --grace-hours; cùng thư mục tạm còn sót của lượt chuyển bị ngắt.
     Bước 1 chỉ duyệt thư mục <owner_id> (tên là số) nên không đụng vào _derived.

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
from app.database.database import get_worker_session_factory
from app.models.exam import Exam
from app.models.exam_paper import ExamPaper
from app.models.exam_source import ExamImportJob, ExamSourceFile
from app.modules.exams.source_files.libreoffice import derived_root, is_sha256
from app.modules.exams.source_files.repository import (
    lock_source_storage,
    resolve_owned_file,
)

SOURCE_SUFFIXES = {".pdf", ".docx"}


def _old(path: Path, grace_seconds: float) -> bool:
    try:
        return time.time() - path.stat().st_mtime > grace_seconds
    except FileNotFoundError:
        return False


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
                if entry.name.startswith("tmp") and _old(entry, max(grace_seconds, 86_400)):
                    found.append(entry)
            elif entry.suffix in SOURCE_SUFFIXES and relative not in known and _old(entry, grace_seconds):
                found.append(entry)
    return found


def derived_orphans(root: Path, known_sha256: set[str], grace_seconds: float) -> list[Path]:
    """Thư mục _derived/<sha256> không còn tệp đề cùng sha và đã cũ, cùng thư mục tạm cũ hơn một ngày bên trong."""
    found: list[Path] = []
    derived = derived_root(root)
    if not derived.is_dir():
        return found
    for entry in derived.iterdir():
        if entry.is_symlink() or not entry.is_dir() or not is_sha256(entry.name):
            continue
        if entry.name not in known_sha256:
            if _old(entry, grace_seconds):
                found.append(entry)
            continue
        for child in entry.iterdir():
            if child.is_dir() and child.name.startswith("tmp") and _old(child, max(grace_seconds, 86_400)):
                found.append(child)
    return found


def main() -> int:
    parser = argparse.ArgumentParser(description="Dọn tệp đề gốc không còn dùng.")
    parser.add_argument("--grace-hours", type=float, default=24, help="chỉ xóa tệp mồ côi cũ hơn số giờ này")
    parser.add_argument("--unused-days", type=int, default=0, help="xóa tệp đề chưa đề nào dùng sau N ngày (0 = tắt)")
    parser.add_argument("--apply", action="store_true", help="xóa thật; mặc định chỉ in")
    args = parser.parse_args()
    root = Path(settings.exam_source_storage_root)

    factory = get_worker_session_factory()
    used = select(ExamPaper.source_file_id).where(ExamPaper.source_file_id.is_not(None)).union(
        select(Exam.source_file_id).where(Exam.source_file_id.is_not(None))
    )
    candidates = select(ExamSourceFile.id, ExamSourceFile.owner_id, ExamSourceFile.storage_path).where(
        ExamSourceFile.created_at < center_local_now() - timedelta(days=args.unused_days),
        ExamSourceFile.id.not_in(used),
    )
    with factory() as db:
        unused = list(db.execute(candidates)) if args.unused_days > 0 else []

    for source in unused:
        logger.info("Tệp đề chưa dùng sau {} ngày: #{} {}", args.unused_days, source.id, source.storage_path)
        if not args.apply:
            continue
        with lock_source_storage(root, source.owner_id):
            with factory.begin() as db:
                current = db.execute(candidates.where(ExamSourceFile.id == source.id).with_for_update()).first()
                if current is None:
                    continue
                db.execute(delete(ExamImportJob).where(ExamImportJob.source_file_id == source.id))
                db.execute(delete(ExamSourceFile).where(ExamSourceFile.id == source.id))
            path = resolve_owned_file(root, source.owner_id, current.storage_path)
            if path is not None:
                path.unlink(missing_ok=True)

    with factory() as db:
        known = set(db.scalars(select(ExamSourceFile.storage_path)))
    grace_seconds = args.grace_hours * 3600
    orphans = orphan_files(root, known, grace_seconds)
    for path in orphans:
        logger.info("Tệp không có trong DB: {}", path)
        if not args.apply:
            continue
        with lock_source_storage(root, int(path.parent.name)):
            if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()) or not _old(path, grace_seconds):
                continue
            relative = path.relative_to(root).as_posix()
            with factory() as db:
                if db.scalar(select(ExamSourceFile.id).where(ExamSourceFile.storage_path == relative)) is not None:
                    continue
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink(missing_ok=True)

    with factory() as db:
        known_sha256 = set(db.scalars(select(ExamSourceFile.sha256)))
    derived = derived_orphans(root, known_sha256, grace_seconds)
    for path in derived:
        logger.info("Bản dựng không còn tệp đề: {}", path)
        if not args.apply:
            continue
        sha = path.name if path.parent == derived_root(root) else path.parent.name
        with factory() as db:
            if path.parent == derived_root(root) and db.scalar(
                select(ExamSourceFile.id).where(ExamSourceFile.sha256 == sha).limit(1)
            ) is not None:
                continue
        try:
            shutil.rmtree(path)
        except OSError as error:  # Windows: tệp đang mở bởi một request; lần dọn sau xóa tiếp
            logger.warning("Chưa xóa được {}: {}", path, error)
    action = "Đã xóa" if args.apply else "Sẽ xóa (chạy lại với --apply)"
    logger.info(
        "{} {} tệp đề chưa dùng, {} tệp mồ côi và {} bản dựng.", action, len(unused), len(orphans), len(derived),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
