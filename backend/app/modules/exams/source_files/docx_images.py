"""Đọc ảnh trong tệp Word (word/media/...) để trình duyệt hiển thị.

Ảnh trình duyệt xem được (PNG, JPEG...) trả nguyên bản. Ảnh WMF/EMF (công thức MathType, hình vẽ Office) được
đổi sang PNG và lưu đệm tại <storage_root>/_derived/<sha256>/media/<tên ảnh>.v3.png. Thứ tự bộ đổi:
1. LibreOffice nếu máy có (đổi theo lô các ảnh WMF/EMF của tệp sang PDF, mỗi lô một lần chạy soffice, rồi dựng PDF
   thành PNG bằng pdfium);
2. trên Windows: GDI của hệ điều hành (cùng bộ vẽ Word dùng), qua ctypes;
3. không có bộ nào: OfficeConverterUnavailable.
PNG kết quả được cắt sát phần nét vẽ (chừa lề nhỏ) ở METAFILE_DPI theo kích thước thật ghi trong header, để công
thức nằm gọn trong dòng chữ.
"""

import io
import os
import re
import struct
import sys
from functools import cache
from pathlib import Path, PurePosixPath
from tempfile import NamedTemporaryFile, TemporaryDirectory
from threading import Lock
from zipfile import BadZipFile, ZipFile, ZipInfo

from .exceptions import (
    OfficeConversionFailed,
    OfficeConverterUnavailable,
    SourceFileNotFoundError,
    SourceFileReadError,
)
from .libreoffice import (
    BUSY_WAIT_SECONDS,
    exclusive_file_lock,
    find_soffice,
    run_soffice,
    source_digest,
)
from .safety import MAX_COMPRESSION_RATIO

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
# Đổi hậu tố khi cách tạo PNG thay đổi để bỏ qua bản đệm cũ: .png là cả trang giấy LibreOffice, .v2.png phóng
# công thức ngắn vừa khung nên cao gấp tới 2 lần thật.
_CACHE_SUFFIX = ".v3.png"
# LibreOffice tự phóng to ảnh nhỏ hơn khoảng 1 inch và thu nhỏ ảnh to hơn trang giấy, không theo tỉ lệ nào cố định.
# Trước khi chuyển, sửa header WMF để cạnh dài của khung đúng bằng bấy nhiêu inch (nằm giữa hai ngưỡng đó), sau đó
# dựng PDF ở tỉ lệ bù lại hệ số đã phóng.
_LIBREOFFICE_FRAME_INCHES = 4.0
_POINTS_PER_INCH = 72
# PDFium không an toàn đa luồng (và nhả GIL): request trong threadpool của FastAPI chỉ dùng pdfium khi giữ khóa này,
# từ lúc mở PDF tới khi đóng. Khóa .media.lock chỉ chặn cùng một tệp đề, không chặn hai tệp khác nhau.
_PDFIUM_LOCK = Lock()
_INK_THRESHOLD = 8  # điểm ảnh tối hơn nền trắng quá mức này mới tính là nét vẽ
_TRIM_PADDING = 4  # lề trắng quanh nét vẽ, theo điểm ảnh METAFILE_DPI (2 px khi hiển thị)
_BLANK_SIDE = 16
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
    cached = _cached_png(media_directory, reference)
    if cached.is_file():
        return cached.read_bytes()

    if find_soffice() is not None:
        _convert_batch_with_libreoffice(file_path, reference, derived_root, media_directory)
    elif gdi_available():
        data = _read_metafile(file_path, reference)
        # GDI vẽ đúng kích thước thật ở METAFILE_DPI: chỉ cần cắt bỏ khoảng trắng quanh nét vẽ.
        _write_atomic(cached, _png_bytes(_trimmed(_flattened_image(render_metafile_with_gdi(data)))))
    else:
        raise OfficeConverterUnavailable("Máy chủ chưa cài LibreOffice để hiển thị ảnh công thức WMF/EMF.")
    if not cached.is_file():
        raise OfficeConversionFailed("Không đổi được ảnh công thức sang PNG.")
    return cached.read_bytes()


def _cached_png(media_directory: Path, reference: str) -> Path:
    return media_directory / f"{PurePosixPath(reference).name}{_CACHE_SUFFIX}"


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
        if _cached_png(media_directory, reference).is_file():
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
                    if not _cached_png(media_directory, name).is_file()
                ]
                media_directory.mkdir(mode=0o750, parents=True, exist_ok=True)
                with TemporaryDirectory(dir=media_directory.parent, prefix="tmp") as temporary:
                    work = Path(temporary)
                    inputs = work / "in"
                    inputs.mkdir()
                    # Tên tạm theo số thứ tự: tránh trùng image1.wmf/image1.emf (cùng ra image1.pdf) và tên lạ.
                    metafiles: dict[str, tuple[bytes, float]] = {}
                    for index, name in enumerate(batch):
                        try:
                            data = _read_member(archive, archive.getinfo(name))
                        except SourceFileReadError:
                            if name == reference:
                                raise
                            continue
                        converted, enlarged = _libreoffice_input(data)
                        metafiles[name] = data, enlarged
                        (inputs / f"m{index}{PurePosixPath(name).suffix.lower()}").write_bytes(converted)
                    files = sorted(path.name for path in inputs.iterdir())
                    output = work / "out"
                    run_soffice(
                        ["--convert-to", "pdf", "--outdir", str(output), *(f"in/{name}" for name in files)],
                        workdir=work, lock_dir=derived_root, timeout=MEDIA_TIMEOUT_SECONDS,
                    )
                    for index, name in enumerate(batch):
                        produced = output / f"m{index}.pdf"
                        if name not in metafiles or not produced.is_file() or produced.stat().st_size > _MAX_IMAGE_BYTES:
                            continue
                        try:
                            png = _render_libreoffice_pdf(produced.read_bytes(), *metafiles[name])
                        except (OSError, ValueError):
                            continue
                        _write_atomic(_cached_png(media_directory, name), png)
        except (FileNotFoundError, KeyError, BadZipFile, RuntimeError, NotImplementedError) as exc:
            raise SourceFileNotFoundError("Không tìm thấy ảnh Word.") from exc


def _libreoffice_input(data: bytes) -> tuple[bytes, float]:
    """(bản gửi LibreOffice, hệ số đã phóng khung ảnh).

    Chỉ sửa WMF có header Aldus: đổi số đơn vị mỗi inch để cạnh dài của khung bằng _LIBREOFFICE_FRAME_INCHES (tính
    lại checksum), nội dung vẽ giữ nguyên. EMF và WMF không header gửi nguyên bản, hệ số 1.
    """
    if data[:4] != b"\xd7\xcd\xc6\x9a" or len(data) < 22:
        return data, 1.0
    _, _, left, top, right, bottom, units_per_inch = struct.unpack("<IHhhhhH", data[:16])
    side = max(abs(right - left), abs(bottom - top))
    if units_per_inch <= 0 or side <= 0:
        return data, 1.0
    adjusted = min(0xFFFF, max(1, round(side / _LIBREOFFICE_FRAME_INCHES)))
    header = bytearray(data[:22])
    struct.pack_into("<H", header, 14, adjusted)
    checksum = 0
    for (word,) in struct.iter_unpack("<H", bytes(header[:20])):
        checksum ^= word
    struct.pack_into("<H", header, 20, checksum)
    return bytes(header) + data[22:], units_per_inch / adjusted


def _render_libreoffice_pdf(pdf: bytes, metafile: bytes, enlarged: float) -> bytes:
    """Dựng trang PDF LibreOffice xuất cho một ảnh WMF/EMF thành PNG cắt sát nét vẽ, ở METAFILE_DPI cỡ thật.

    PDF giữ nét vector và có kích thước trang theo point, nên không phụ thuộc khổ giấy hay độ phân giải PNG của
    LibreOffice. Lượt 1 dựng cả trang ở 1 px/point để tìm vùng nét vẽ; lượt 2 chỉ dựng vùng đó ở tỉ lệ
    METAFILE_DPI / 72 chia cho hệ số đã phóng khung (_libreoffice_input). Nét vẽ không thể to hơn khung trong header:
    nếu LibreOffice vẫn tự phóng (EMF nhỏ hơn khoảng 1 inch) thì co về vừa khung. WMF không header thì không biết cỡ
    thật, giữ cỡ LibreOffice tự chọn (có thể đã bị phóng).
    """
    import pypdfium2 as pdfium

    with _PDFIUM_LOCK:
        image = _render_pdf_ink(pdfium, pdf, metafile, enlarged)
    return _png_bytes(_trimmed(image)) if image is not None else _png_bytes(_blank())


def _render_pdf_ink(pdfium, pdf: bytes, metafile: bytes, enlarged: float):
    """Phần gọi pdfium của _render_libreoffice_pdf (gọi khi đã giữ _PDFIUM_LOCK). None nếu trang trắng trơn."""
    try:
        document = pdfium.PdfDocument(pdf)
    except pdfium.PdfiumError as exc:
        raise ValueError("PDF LibreOffice hỏng.") from exc
    try:
        if len(document) < 1:
            raise ValueError("PDF LibreOffice không có trang.")
        page = document[0]
        width, height = page.get_size()
        if not (0 < width <= _MAX_RENDER_SIDE and 0 < height <= _MAX_RENDER_SIDE):
            raise ValueError("Trang PDF quá lớn.")
        box = _ink_box(page.render(scale=1).to_pil().convert("RGB"))
        if box is None:
            return None
        ink_width, ink_height = box[2] - box[0], box[3] - box[1]
        scale = METAFILE_DPI / _POINTS_PER_INCH / enlarged
        try:
            frame_width, frame_height, _ = metafile_pixel_size(metafile)
        except OfficeConversionFailed:
            pass
        else:
            scale = min(scale, frame_width / ink_width, frame_height / ink_height)
        limit = _MAX_RENDER_SIDE - 2 * _TRIM_PADDING
        scale = min(scale, limit / (ink_width + 2), limit / (ink_height + 2))
        # Lề 1 point quanh vùng nét vẽ: phần khử răng cưa ở mép không bị cắt mất.
        crop = (
            max(0, box[0] - 1), max(0, height - box[3] - 1), max(0, width - box[2] - 1), max(0, box[1] - 1),
        )
        return page.render(scale=scale, crop=crop).to_pil().convert("RGB")
    except pdfium.PdfiumError as exc:
        raise ValueError("Không dựng được PDF LibreOffice.") from exc
    finally:
        document.close()


def _flattened_image(data: bytes):
    """Đặt ảnh PNG lên nền trắng (ảnh trong suốt hiện thành nền đen ở vài trình xem), trả ảnh RGB."""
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
    return flattened


def _ink_box(image) -> tuple[int, int, int, int] | None:
    """Khung bao phần nét vẽ của ảnh RGB nền trắng, None nếu ảnh trắng trơn."""
    from PIL import ImageOps

    return ImageOps.invert(image.convert("L")).point(lambda value: 255 if value > _INK_THRESHOLD else 0).getbbox()


def _trimmed(image):
    """Cắt ảnh RGB nền trắng sát nét vẽ, chừa lề nhỏ. Ảnh trắng trơn (bộ đổi không vẽ được gì) thành ô trắng nhỏ."""
    box = _ink_box(image)
    return _blank() if box is None else _padded(image.crop(box))


def _blank():
    from PIL import Image

    return Image.new("RGB", (_BLANK_SIDE, _BLANK_SIDE), "white")


def _padded(image, padding: int = _TRIM_PADDING):
    from PIL import Image

    framed = Image.new("RGB", (image.width + 2 * padding, image.height + 2 * padding), "white")
    framed.paste(image, (padding, padding))
    return framed


def _png_bytes(image) -> bytes:
    buffer = io.BytesIO()
    image.save(buffer, "PNG", optimize=True)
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
