"""Bản xem trước PDF của tệp Word, dựng bằng LibreOffice để giáo viên thấy đề gần đúng như trong Word.

Lưu đệm tại <storage_root>/_derived/<sha256>/preview.pdf: lần đầu chuyển (tối đa PREVIEW_TIMEOUT_SECONDS), các lần
sau trả tệp có sẵn. Mỗi sha có khóa riêng nên nhiều request cùng lúc chỉ chuyển một lần.

LibreOffice chỉ đọc một bản sao đã gỡ liên kết ra ngoài: quan hệ TargetMode="External" (ảnh liên kết, mẫu, khung
con...) và trường INCLUDEPICTURE/INCLUDETEXT/LINK/DDE, để tệp đề không khiến máy chủ tải URL hay đọc tệp khác.
"""

import os
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile

from app.modules.exams.libreoffice import (
    BUSY_WAIT_SECONDS,
    OfficeConversionFailed,
    OfficeOutputInvalid,
    exclusive_file_lock,
    is_sha256,
    run_soffice,
)
from app.modules.exams.teacher.imports.readers.safety import (
    MAX_COMPRESSION_RATIO,
    MAX_TOTAL_UNCOMPRESSED,
    MAX_XML_BYTES,
    MAX_ZIP_ENTRIES,
)

PREVIEW_TIMEOUT_SECONDS = 90.0
MAX_PREVIEW_BYTES = 50 * 1024 * 1024
PREVIEW_NAME = "preview.pdf"

_EXTERNAL_RELATIONSHIP = re.compile(
    r"<(?:\w+:)?Relationship\b[^>]*\bTargetMode\s*=\s*[\"']External[\"'][^>]*?"
    r"(?:/>|>.*?</(?:\w+:)?Relationship\s*>)",
    re.DOTALL | re.IGNORECASE,
)
_FIELD_TOKEN = re.compile(
    r"<(?:\w+:)?fldChar\b[^>]*?\bfldCharType\s*=\s*[\"'](?P<char>begin|separate|end)[\"'][^>]*>"
    r"|<(?:\w+:)?(?:instrText|delInstrText)\b[^>/]*>(?P<instr>.*?)</(?:\w+:)?(?:instrText|delInstrText)\s*>",
    re.DOTALL,
)
_SIMPLE_FIELD = re.compile(
    r"(<(?:\w+:)?fldSimple\b[^>]*?\b(?:\w+:)?instr\s*=\s*)([\"'])(?P<instr>.*?)\2",
    re.DOTALL,
)
_LINKING_FIELD = re.compile(r"\s*(?:INCLUDEPICTURE|INCLUDETEXT|INCLUDE|IMPORT|LINK|DDEAUTO|DDE)\b", re.IGNORECASE)


def docx_preview_pdf(source_path: Path, sha: str, derived_root: Path) -> Path:
    """Đường dẫn PDF xem trước của tệp Word `source_path` (nội dung có sha256 = `sha`)."""
    if not is_sha256(sha):
        raise ValueError("sha256 không hợp lệ.")
    directory = derived_root / sha
    target = directory / PREVIEW_NAME
    if target.is_file():
        return target
    # Request khác đang chuyển cùng tệp: chờ nó xong rồi dùng kết quả.
    with exclusive_file_lock(directory / ".preview.lock", PREVIEW_TIMEOUT_SECONDS + 2 * BUSY_WAIT_SECONDS + 10):
        if target.is_file():
            return target
        # Thư mục tạm cùng ổ đĩa với đích để os.replace là thao tác đổi tên nguyên tử.
        with TemporaryDirectory(dir=directory, prefix="tmp") as temporary:
            work = Path(temporary)
            source = work / "in.docx"
            sanitize_docx(source_path, source)
            output = work / "out"
            run_soffice(
                ["--convert-to", "pdf", "--outdir", str(output), str(source)],
                workdir=work, lock_dir=derived_root, timeout=PREVIEW_TIMEOUT_SECONDS,
            )
            produced = output / "in.pdf"
            _check_pdf(produced)
            os.replace(produced, target)
    return target


def sanitize_docx(source_path: Path, destination: Path) -> None:
    """Chép tệp Word sang `destination`, bỏ quan hệ ra ngoài và vô hiệu hóa trường nhúng tệp/liên kết."""
    try:
        with ZipFile(source_path) as archive, ZipFile(destination, "w", ZIP_DEFLATED) as output:
            infos = archive.infolist()
            if len(infos) > MAX_ZIP_ENTRIES or sum(info.file_size for info in infos) > MAX_TOTAL_UNCOMPRESSED:
                raise OfficeConversionFailed("Tệp Word quá lớn để xem trước.")
            for info in infos:
                if info.is_dir():
                    continue
                if info.file_size > MAX_COMPRESSION_RATIO * max(info.compress_size, 1) and info.file_size > 1024 * 1024:
                    raise OfficeConversionFailed("Tệp Word có thành phần nén bất thường.")
                name = info.filename.lower()
                if name.endswith(".rels") or (name.startswith("word/") and name.endswith(".xml")):
                    if info.file_size > MAX_XML_BYTES:
                        raise OfficeConversionFailed("Tệp Word quá lớn để xem trước.")
                    data = archive.read(info)
                    rewrite = strip_external_relationships if name.endswith(".rels") else neutralize_linking_fields
                    output.writestr(info.filename, rewrite(data))
                    continue
                # Ảnh và phần nhị phân khác: chép theo dòng, không giữ cả phần trong bộ nhớ.
                with archive.open(info) as part, output.open(info.filename, "w", force_zip64=True) as copy:
                    shutil.copyfileobj(part, copy, 1024 * 1024)
    except (BadZipFile, KeyError, RuntimeError, NotImplementedError, ValueError) as exc:
        raise OfficeConversionFailed("Không mở được nội dung Word (.docx).") from exc


def strip_external_relationships(data: bytes) -> bytes:
    text = data.decode("utf-8", errors="surrogateescape")
    return _EXTERNAL_RELATIONSHIP.sub("", text).encode("utf-8", errors="surrogateescape")


def neutralize_linking_fields(data: bytes) -> bytes:
    """Xóa mã trường INCLUDEPICTURE/INCLUDETEXT/LINK/DDE; phần kết quả đã lưu trong tệp vẫn được hiển thị."""
    text = data.decode("utf-8", errors="surrogateescape")
    if "instr" not in text:
        return data
    blank: list[tuple[int, int]] = []
    # Mỗi trường phức (begin … separate … end) có thể lồng nhau; mã trường có thể bị tách qua nhiều instrText.
    stack: list[tuple[list[tuple[int, int]], list[str], list[bool]]] = []
    for match in _FIELD_TOKEN.finditer(text):
        char = match.group("char")
        if char is None:
            if stack and not stack[-1][2][0]:
                stack[-1][0].append(match.span("instr"))
                stack[-1][1].append(match.group("instr"))
            continue
        if char == "begin":
            stack.append(([], [], [False]))
            continue
        if not stack:
            continue
        spans, parts, decided = stack[-1]
        if not decided[0]:
            decided[0] = True
            if _LINKING_FIELD.match("".join(parts)):
                blank.extend(spans)
        if char == "end":
            stack.pop()
    for start, end in reversed(blank):
        text = text[:start] + text[end:]
    text = _SIMPLE_FIELD.sub(
        lambda match: match.group(0) if not _LINKING_FIELD.match(match.group("instr"))
        else f"{match.group(1)}{match.group(2)}{match.group(2)}",
        text,
    )
    return text.encode("utf-8", errors="surrogateescape")


def _check_pdf(path: Path) -> None:
    if not path.is_file():
        raise OfficeConversionFailed()
    size = path.stat().st_size
    if size == 0 or size > MAX_PREVIEW_BYTES:
        raise OfficeOutputInvalid()
    with path.open("rb") as produced:
        if produced.read(5) != b"%PDF-":
            raise OfficeOutputInvalid()
