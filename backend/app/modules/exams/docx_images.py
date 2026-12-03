"""Đọc ảnh trong tệp Word (word/media/...) để trình duyệt hiển thị.

Ảnh trình duyệt xem được (PNG, JPEG...) trả nguyên bản. Ảnh WMF/EMF (công thức MathType, hình vẽ Office) được
đổi sang PNG và lưu đệm tại <storage_root>/_derived/<sha256>/media/<tên ảnh>.png. Thứ tự bộ đổi:
1. LibreOffice nếu máy có (đổi theo lô các ảnh WMF/EMF của tệp, mỗi lô một lần chạy soffice);
2. trên Windows: GDI của hệ điều hành (cùng bộ vẽ Word dùng), qua ctypes;
3. không có bộ nào: OfficeConverterUnavailable.
"""

import io
import os
import re
import struct
import sys
from functools import cache
from pathlib import Path, PurePosixPath
from tempfile import NamedTemporaryFile, TemporaryDirectory
from zipfile import BadZipFile, ZipFile, ZipInfo

from app.modules.exams.libreoffice import (
    BUSY_WAIT_SECONDS,
    OfficeConversionFailed,
    OfficeConverterUnavailable,
    exclusive_file_lock,
    find_soffice,
    run_soffice,
    source_digest,
)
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
    # Trình duyệt không hiển thị được: trả PNG đã đổi.
    ".wmf": "image/png",
    ".emf": "image/png",
}
_METAFILE_SUFFIXES = {".wmf", ".emf"}
# Tên ảnh WMF/EMF còn được dùng làm tên tệp đệm trên đĩa, nên chỉ nhận tên đơn giản như image12.wmf.
_SAFE_MEDIA_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}")
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"

METAFILE_DPI = 192  # gấp đôi 96 dpi của trình duyệt: hiển thị ở 1/2 kích thước điểm ảnh để nét trên màn hình dày
_MAX_RENDER_SIDE = 4096
_LIBREOFFICE_BATCH = 100
MEDIA_TIMEOUT_SECONDS = 120.0


def docx_image_type(reference: str) -> str | None:
    """Kiểu MIME trả cho trình duyệt nếu `reference` là ảnh hợp lệ trong word/media/, không thì None."""
    asset = PurePosixPath(reference)
    if len(reference) > 255 or asset.parent != PurePosixPath("word/media") or asset.as_posix() != reference:
        return None
    suffix = asset.suffix.lower()
    if suffix in _METAFILE_SUFFIXES and not _SAFE_MEDIA_NAME.fullmatch(asset.name):
        return None
    return _IMAGE_TYPES.get(suffix)


def paper_image_references(structure: dict) -> set[str]:
    references = set()
    for section in (structure or {}).get("sections", []):
        for question in section.get("questions", []):
            content = question.get("content") or {}
            blocks = [*content.get("stem", [])]
            for option in content.get("options", {}).values():
                blocks.extend(option)
            while blocks:
                block = blocks.pop()
                if block.get("kind") in ("image", "formula"):
                    ref = block.get("ref")
                    if isinstance(ref, str) and docx_image_type(ref):
                        references.add(ref)
                elif block.get("kind") == "table":
                    for row in block.get("rows") or []:
                        for cell in row:
                            blocks.extend(cell)
    return references


def read_docx_image(file_path: Path, reference: str, derived_root: Path) -> tuple[bytes, str]:
    media_type = docx_image_type(reference)
    if media_type is None:
        raise SourceFileNotFoundError("Không tìm thấy ảnh Word.")
    if PurePosixPath(reference).suffix.lower() in _METAFILE_SUFFIXES:
        return _converted_metafile(file_path, reference, derived_root), media_type
    try:
        with ZipFile(file_path) as archive:
            return _read_member(archive, archive.getinfo(reference)), media_type
    except (FileNotFoundError, KeyError, BadZipFile, RuntimeError, NotImplementedError) as exc:
        raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc


def _read_member(archive: ZipFile, info: ZipInfo) -> bytes:
    if info.file_size > _MAX_IMAGE_BYTES or info.file_size > MAX_COMPRESSION_RATIO * max(info.compress_size, 1):
        raise SourceFileReadError("Ảnh Word quá lớn để xem.")
    with archive.open(info) as image:
        return image.read(_MAX_IMAGE_BYTES)


# ----- WMF/EMF -> PNG -----
def _converted_metafile(file_path: Path, reference: str, derived_root: Path) -> bytes:
    try:
        sha = source_digest(file_path)
    except FileNotFoundError as exc:
        raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc
    media_directory = derived_root / sha / "media"
    cached = media_directory / f"{PurePosixPath(reference).name}.png"
    if cached.is_file():
        return cached.read_bytes()

    if find_soffice() is not None:
        _convert_batch_with_libreoffice(file_path, reference, derived_root, media_directory)
    elif gdi_available():
        data = _read_metafile(file_path, reference)
        _write_atomic(cached, render_metafile_with_gdi(data))
    else:
        raise OfficeConverterUnavailable("Máy chủ chưa cài LibreOffice để hiển thị ảnh công thức WMF/EMF.")
    if not cached.is_file():
        raise OfficeConversionFailed("Không đổi được ảnh công thức sang PNG.")
    return cached.read_bytes()


def gdi_available() -> bool:
    return sys.platform == "win32"


def _read_metafile(file_path: Path, reference: str) -> bytes:
    try:
        with ZipFile(file_path) as archive:
            return _read_member(archive, archive.getinfo(reference))
    except (FileNotFoundError, KeyError, BadZipFile, RuntimeError, NotImplementedError) as exc:
        raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc


def _convert_batch_with_libreoffice(file_path: Path, reference: str, derived_root: Path, media_directory: Path) -> None:
    """Đổi một lô ảnh WMF/EMF (lô chứa ảnh được hỏi) trong một lần chạy soffice."""
    # Other requests can try again once the active conversion has filled the cache.
    with exclusive_file_lock(media_directory.parent / ".media.lock", BUSY_WAIT_SECONDS):
        if (media_directory / f"{PurePosixPath(reference).name}.png").is_file():
            return
        try:
            with ZipFile(file_path) as archive:
                names = sorted(
                    info.filename for info in archive.infolist()
                    if docx_image_type(info.filename) and PurePosixPath(info.filename).suffix.lower() in _METAFILE_SUFFIXES
                )
                if reference not in names:
                    raise SourceFileNotFoundError("Không tìm thấy ảnh Word.")
                start = names.index(reference) // _LIBREOFFICE_BATCH * _LIBREOFFICE_BATCH
                batch = [
                    name for name in names[start:start + _LIBREOFFICE_BATCH]
                    if not (media_directory / f"{PurePosixPath(name).name}.png").is_file()
                ]
                media_directory.mkdir(mode=0o750, parents=True, exist_ok=True)
                with TemporaryDirectory(dir=media_directory.parent, prefix="tmp") as temporary:
                    work = Path(temporary)
                    inputs = work / "in"
                    inputs.mkdir()
                    # Tên tạm theo số thứ tự: tránh trùng image1.wmf/image1.emf (cùng ra image1.png) và tên lạ.
                    for index, name in enumerate(batch):
                        try:
                            data = _read_member(archive, archive.getinfo(name))
                        except SourceFileReadError:
                            if name == reference:
                                raise
                            continue
                        (inputs / f"m{index}{PurePosixPath(name).suffix.lower()}").write_bytes(data)
                    files = sorted(path.name for path in inputs.iterdir())
                    output = work / "out"
                    run_soffice(
                        ["--convert-to", "png", "--outdir", str(output), *(f"in/{name}" for name in files)],
                        workdir=work, lock_dir=derived_root, timeout=MEDIA_TIMEOUT_SECONDS,
                    )
                    for index, name in enumerate(batch):
                        produced = output / f"m{index}.png"
                        if not produced.is_file() or produced.stat().st_size > _MAX_IMAGE_BYTES:
                            continue
                        try:
                            png = _flatten_png(produced.read_bytes())
                        except (OSError, ValueError):
                            continue
                        _write_atomic(media_directory / f"{PurePosixPath(name).name}.png", png)
        except (FileNotFoundError, KeyError, BadZipFile, RuntimeError, NotImplementedError) as exc:
            raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc


def _flatten_png(data: bytes) -> bytes:
    """Đặt ảnh lên nền trắng (ảnh trong suốt hiện thành nền đen ở vài trình xem) và ghi lại PNG."""
    from PIL import Image

    if not data.startswith(_PNG_SIGNATURE):
        raise ValueError("Không phải PNG.")
    with Image.open(io.BytesIO(data)) as image:
        if image.width * image.height > _MAX_RENDER_SIDE * _MAX_RENDER_SIDE:
            raise ValueError("Ảnh quá lớn.")
        image.load()
        rgba = image.convert("RGBA")
    flattened = Image.new("RGB", rgba.size, "white")
    flattened.paste(rgba, mask=rgba.getchannel("A"))
    buffer = io.BytesIO()
    flattened.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


def _write_atomic(target: Path, data: bytes) -> None:
    target.parent.mkdir(mode=0o750, parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=target.parent, prefix=".tmp", suffix=".png", delete=False) as temporary:
        temporary.write(data)
    try:
        os.replace(temporary.name, target)
    except OSError:
        os.unlink(temporary.name)
        # Windows: request khác vừa ghi cùng ảnh và đang đọc nó; nội dung như nhau nên dùng bản đó.
        if not target.is_file():
            raise


def metafile_pixel_size(data: bytes, dpi: int = METAFILE_DPI) -> tuple[int, int, float]:
    """(rộng, cao, dpi thực dùng) khi vẽ WMF có header Aldus hoặc EMF ở `dpi`, thu nhỏ nếu cạnh vượt giới hạn."""
    if data[:4] == b"\xd7\xcd\xc6\x9a" and len(data) >= 22:
        _, _, left, top, right, bottom, units_per_inch = struct.unpack("<IHhhhhH", data[:16])
        if units_per_inch <= 0:
            raise OfficeConversionFailed("Ảnh WMF hỏng.")
        width_inch, height_inch = abs(right - left) / units_per_inch, abs(bottom - top) / units_per_inch
    elif len(data) >= 88 and struct.unpack("<I", data[:4])[0] == 1 and data[40:44] == b" EMF":
        left, top, right, bottom = struct.unpack("<iiii", data[24:40])  # rclFrame, đơn vị 0,01 mm
        width_inch, height_inch = abs(right - left) / 2540, abs(bottom - top) / 2540
    else:
        raise OfficeConversionFailed("Ảnh WMF/EMF không đúng định dạng.")
    if width_inch <= 0 or height_inch <= 0:
        raise OfficeConversionFailed("Ảnh WMF/EMF không có kích thước.")
    scale = min(float(dpi), _MAX_RENDER_SIDE / width_inch, _MAX_RENDER_SIDE / height_inch)
    return max(1, round(width_inch * scale)), max(1, round(height_inch * scale)), scale


def render_metafile_with_gdi(data: bytes, dpi: int = METAFILE_DPI) -> bytes:
    """Vẽ WMF/EMF bằng GDI của Windows lên nền trắng, trả PNG.

    Không dùng Image.load(dpi=...) của Pillow: Pillow gọi SetWinMetaFileBits không kèm kích thước (METAFILEPICT),
    GDI co giãn không đều theo màn hình nên chữ công thức MathType (đặt từng ký tự bằng mảng dx) bị chồng lên nhau.
    Ở đây truyền kích thước thật từ header Aldus nên bản vẽ giống Word.
    """
    import ctypes
    from ctypes import wintypes

    from PIL import Image

    width, height, _ = metafile_pixel_size(data, dpi)
    gdi32, user32, METAFILEPICT, BITMAPINFOHEADER = _gdi()

    if data[:4] == b"\xd7\xcd\xc6\x9a":
        _, _, left, top, right, bottom, units_per_inch = struct.unpack("<IHhhhhH", data[:16])
        body = data[22:]
        # MM_ANISOTROPIC (8), kích thước theo 0,01 mm.
        picture = METAFILEPICT(
            8, round(abs(right - left) / units_per_inch * 2540), round(abs(bottom - top) / units_per_inch * 2540), None,
        )
        reference = gdi32.CreateCompatibleDC(None)
        try:
            metafile = gdi32.SetWinMetaFileBits(len(body), body, reference, ctypes.byref(picture))
        finally:
            gdi32.DeleteDC(reference)
    else:
        metafile = gdi32.SetEnhMetaFileBits(len(data), data)
    if not metafile:
        raise OfficeConversionFailed("Không đọc được ảnh WMF/EMF.")

    device = gdi32.CreateCompatibleDC(None)
    bitmap = None
    previous = None
    try:
        header = BITMAPINFOHEADER(ctypes.sizeof(BITMAPINFOHEADER), width, -height, 1, 32, 0, 0, 0, 0, 0, 0)
        bits = ctypes.c_void_p()
        bitmap = gdi32.CreateDIBSection(device, ctypes.byref(header), 0, ctypes.byref(bits), None, 0)
        if not bitmap or not bits.value:
            raise OfficeConversionFailed("Không đủ bộ nhớ để vẽ ảnh WMF/EMF.")
        previous = gdi32.SelectObject(device, bitmap)
        rectangle = wintypes.RECT(0, 0, width, height)
        user32.FillRect(device, ctypes.byref(rectangle), gdi32.GetStockObject(0))  # WHITE_BRUSH
        if not gdi32.PlayEnhMetaFile(device, metafile, ctypes.byref(rectangle)):
            raise OfficeConversionFailed("Không vẽ được ảnh WMF/EMF.")
        gdi32.GdiFlush()
        pixels = ctypes.string_at(bits.value, width * height * 4)
    finally:
        if previous:
            gdi32.SelectObject(device, previous)
        if bitmap:
            gdi32.DeleteObject(bitmap)
        gdi32.DeleteDC(device)
        gdi32.DeleteEnhMetaFile(metafile)

    image = Image.frombuffer("RGB", (width, height), pixels, "raw", "BGRX", 0, 1)
    buffer = io.BytesIO()
    image.save(buffer, "PNG", optimize=True)
    return buffer.getvalue()


@cache
def _gdi():
    """Hàm GDI qua ctypes, khai báo kiểu một lần (chỉ gọi trên Windows)."""
    import ctypes
    from ctypes import wintypes

    gdi32 = ctypes.WinDLL("gdi32")
    user32 = ctypes.WinDLL("user32")

    class METAFILEPICT(ctypes.Structure):
        _fields_ = [("mm", wintypes.LONG), ("xExt", wintypes.LONG), ("yExt", wintypes.LONG), ("hMF", wintypes.HANDLE)]

    class BITMAPINFOHEADER(ctypes.Structure):
        _fields_ = [
            ("biSize", wintypes.DWORD), ("biWidth", wintypes.LONG), ("biHeight", wintypes.LONG),
            ("biPlanes", wintypes.WORD), ("biBitCount", wintypes.WORD), ("biCompression", wintypes.DWORD),
            ("biSizeImage", wintypes.DWORD), ("biXPelsPerMeter", wintypes.LONG), ("biYPelsPerMeter", wintypes.LONG),
            ("biClrUsed", wintypes.DWORD), ("biClrImportant", wintypes.DWORD),
        ]

    gdi32.SetWinMetaFileBits.restype = wintypes.HANDLE
    gdi32.SetWinMetaFileBits.argtypes = [wintypes.UINT, ctypes.c_char_p, wintypes.HDC, ctypes.POINTER(METAFILEPICT)]
    gdi32.SetEnhMetaFileBits.restype = wintypes.HANDLE
    gdi32.SetEnhMetaFileBits.argtypes = [wintypes.UINT, ctypes.c_char_p]
    gdi32.CreateCompatibleDC.restype = wintypes.HDC
    gdi32.CreateCompatibleDC.argtypes = [wintypes.HDC]
    gdi32.CreateDIBSection.restype = wintypes.HBITMAP
    gdi32.CreateDIBSection.argtypes = [
        wintypes.HDC, ctypes.POINTER(BITMAPINFOHEADER), wintypes.UINT, ctypes.POINTER(ctypes.c_void_p),
        wintypes.HANDLE, wintypes.DWORD,
    ]
    gdi32.SelectObject.restype = wintypes.HGDIOBJ
    gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
    gdi32.GetStockObject.restype = wintypes.HGDIOBJ
    gdi32.GetStockObject.argtypes = [ctypes.c_int]
    gdi32.PlayEnhMetaFile.argtypes = [wintypes.HDC, wintypes.HANDLE, ctypes.POINTER(wintypes.RECT)]
    gdi32.DeleteEnhMetaFile.argtypes = [wintypes.HANDLE]
    gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
    gdi32.DeleteDC.argtypes = [wintypes.HDC]
    user32.FillRect.argtypes = [wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.HANDLE]
    return gdi32, user32, METAFILEPICT, BITMAPINFOHEADER
