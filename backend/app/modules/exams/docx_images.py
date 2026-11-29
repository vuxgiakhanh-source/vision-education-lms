from pathlib import Path, PurePosixPath
from zipfile import BadZipFile, ZipFile

from app.modules.exams.teacher.imports.exceptions import SourceFileNotFoundError, SourceFileReadError
from app.modules.exams.teacher.imports.readers.safety import MAX_COMPRESSION_RATIO


_MAX_IMAGE_BYTES = 8 * 1024 * 1024
_IMAGE_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".bmp": "image/bmp",
    ".webp": "image/webp",
}


def docx_image_type(reference: str) -> str | None:
    asset = PurePosixPath(reference)
    if len(reference) > 255 or asset.parent != PurePosixPath("word/media") or asset.as_posix() != reference:
        return None
    return _IMAGE_TYPES.get(asset.suffix.lower())


def read_docx_image(file_path: Path, reference: str) -> tuple[bytes, str]:
    media_type = docx_image_type(reference)
    if media_type is None:
        raise SourceFileNotFoundError("Không tìm thấy ảnh Word.")
    try:
        with ZipFile(file_path) as archive:
            info = archive.getinfo(reference)
            if (info.file_size > _MAX_IMAGE_BYTES
                    or info.file_size > MAX_COMPRESSION_RATIO * max(info.compress_size, 1)):
                raise SourceFileReadError("Ảnh Word quá lớn để xem.")
            with archive.open(info) as image:
                return image.read(_MAX_IMAGE_BYTES), media_type
    except (FileNotFoundError, KeyError, BadZipFile, RuntimeError, NotImplementedError) as exc:
        raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc
