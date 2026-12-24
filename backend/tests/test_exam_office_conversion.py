"""Xem trước Word bằng LibreOffice và đổi ảnh WMF/EMF sang PNG.

Không cần LibreOffice thật: `stub_soffice` là một script Python giả soffice (gọi qua LIBREOFFICE_PATH), ghi lại mỗi
lần chạy vào log và tạo tệp kết quả theo chế độ đặt bằng biến môi trường.
"""

import io
import os
import struct
import sys
import threading
import time
from datetime import timedelta
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace
from zipfile import ZIP_DEFLATED, ZipFile

import pytest
from PIL import Image
from scripts.cleanup_exam_sources import derived_orphans

from app.core.clock import center_local_now
from app.core.config import settings
from app.main import app
from app.modules.exams.attempts.token import AttemptClaims, issue_attempt_token
from app.modules.exams.domain.exceptions import ExamNotFound
from app.modules.exams.source_files import (
    docx_images,
    docx_preview,
    exceptions,
    libreoffice,
)
from app.modules.exams.source_files.docx_preview import docx_preview_pdf
from app.modules.exams.student.room.router import get_room_service
from app.modules.exams.student.room.schemas import StudentQuestionBlock
from app.modules.exams.student.room.service import StudentRoomService
from exam_uploads import UPLOAD_URL, authorization
from exam_uploads import upload_client as upload_client_fixture  # noqa: F401 - pytest fixture
from exam_uploads import upload_session_factory as upload_session_fixture  # noqa: F401 - pytest fixture

DOCX_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
NS = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
)
RELS = (
    '<?xml version="1.0" encoding="UTF-8"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
    'Target="media/image1.wmf"/>'
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" '
    'Target="http://example.invalid/x" TargetMode="External"/>'
    '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" '
    "Target='\\\\attacker\\share\\a.png' TargetMode='External'></Relationship>"
    "</Relationships>"
)
DOCUMENT = (
    f'<?xml version="1.0" encoding="UTF-8"?><w:document {NS}><w:body>'
    "<w:p><w:r><w:t>Câu 1. Tính 1 + 1.</w:t></w:r></w:p>"
    '<w:p><w:fldSimple w:instr=" INCLUDEPICTURE &quot;http://example.invalid/a.png&quot; \\d">'
    "<w:r><w:t>ảnh</w:t></w:r></w:fldSimple></w:p>"
    '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r>'
    '<w:r><w:instrText xml:space="preserve"> INCLUDE</w:instrText></w:r>'
    '<w:r><w:instrText xml:space="preserve">TEXT "C:\\\\secret.docx" </w:instrText></w:r>'
    '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>kết quả cũ</w:t></w:r>'
    '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r>'
    '<w:r><w:instrText> PAGE </w:instrText></w:r>'
    '<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
    '<w:p><w:fldSimple w:instr=" HYPERLINK &quot;http://example.invalid&quot; "><w:r><w:t>link</w:t></w:r>'
    "</w:fldSimple></w:p>"
    "</w:body></w:document>"
)
STUB = r'''
import os, sys, time
from pathlib import Path

args = sys.argv[1:]
with open(os.environ["STUB_SOFFICE_LOG"], "a", encoding="utf-8") as log:
    log.write(" ".join(args) + "\n")
mode = os.environ.get("STUB_SOFFICE_MODE", "ok")
if mode == "hang":
    time.sleep(float(os.environ.get("STUB_SOFFICE_SLEEP", "3")))
    Path(os.environ["STUB_SOFFICE_MARKER"]).write_text("vẫn chạy sau khi quá hạn", encoding="utf-8")
    sys.exit(0)
if mode == "slow":
    time.sleep(1)
if mode == "fail":
    sys.exit(3)
target = args[args.index("--convert-to") + 1].split(":")[0]
outdir = Path(args[args.index("--outdir") + 1])
outdir.mkdir(parents=True, exist_ok=True)
capture = os.environ.get("STUB_SOFFICE_CAPTURE")
for name in args[args.index("--outdir") + 2:]:
    source = Path(name)
    if capture:
        (Path(capture) / source.name).write_bytes(source.read_bytes())
    produced = outdir / (source.stem + "." + target)
    if source.suffix in (".wmf", ".emf"):
        # Ảnh WMF/EMF: PDF thật (trang trắng) để pdfium dựng được.
        from PIL import Image
        Image.new("RGB", (40, 20), "white").save(produced, "PDF", resolution=72)
    elif target == "pdf":
        produced.write_bytes(b"<html>not a pdf</html>" if mode == "garbage" else b"%PDF-1.4\n% stub\n")
'''


@pytest.fixture
def stub_soffice(tmp_path_factory, monkeypatch):
    directory = tmp_path_factory.mktemp("stub-soffice")
    script = directory / "stub.py"
    script.write_text(STUB, encoding="utf-8")
    if os.name == "nt":
        wrapper = directory / "soffice.cmd"
        wrapper.write_text(f'@echo off\r\n"{sys.executable}" "{script}" %*\r\n', encoding="utf-8")
    else:
        wrapper = directory / "soffice"
        wrapper.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n', encoding="utf-8")
        wrapper.chmod(0o755)
    log = directory / "runs.log"
    monkeypatch.setattr(settings, "libreoffice_path", str(wrapper))
    monkeypatch.setenv("STUB_SOFFICE_LOG", str(log))
    monkeypatch.setenv("STUB_SOFFICE_MODE", "ok")

    def runs() -> list[str]:
        return log.read_text(encoding="utf-8").splitlines() if log.exists() else []

    return SimpleNamespace(directory=directory, runs=runs)


def make_docx(document: str = DOCUMENT, rels: str = RELS, media: dict[str, bytes] | None = None) -> bytes:
    buffer = io.BytesIO()
    with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types/>")
        archive.writestr("word/document.xml", document)
        archive.writestr("word/_rels/document.xml.rels", rels)
        for name, data in (media or {}).items():
            archive.writestr(name, data)
    return buffer.getvalue()


def upload(client, document: bytes, teacher: int = 1) -> int:
    response = client.post(
        UPLOAD_URL, headers=authorization(teacher), files={"file": ("de.docx", document, DOCX_TYPE)},
    )
    assert response.status_code == 200
    return response.json()["source_file_id"]


def preview_url(source_id: int) -> str:
    return f"{UPLOAD_URL}/{source_id}/preview.pdf"


# ----- PDF xem trước -----
def test_preview_is_converted_once_then_served_from_cache(upload_client, stub_soffice, tmp_path):
    document = make_docx()
    source_id = upload(upload_client, document)

    first = upload_client.get(preview_url(source_id), headers=authorization(1))
    assert first.status_code == 200
    assert first.content == b"%PDF-1.4\n% stub\n"
    assert first.headers["Content-Type"] == "application/pdf"
    assert first.headers["Cache-Control"] == "no-store"
    assert first.headers["X-Content-Type-Options"] == "nosniff"
    second = upload_client.get(preview_url(source_id), headers=authorization(1))
    assert second.status_code == 200 and second.content == first.content

    [run] = stub_soffice.runs()
    assert "--headless" in run and "-env:UserInstallation=file:" in run and "--convert-to pdf" in run
    profile_arg = next(arg for arg in run.split() if arg.startswith("-env:UserInstallation="))
    assert tmp_path.as_uri() not in profile_arg
    digest = sha256(document).hexdigest()
    assert (tmp_path / "_derived" / digest / "preview.pdf").read_bytes() == first.content
    # Thư mục làm việc (bản sao tệp, hồ sơ LibreOffice) đã được xóa.
    assert not any(path.name.startswith("tmp") for path in (tmp_path / "_derived" / digest).iterdir())


def test_preview_requires_owner_and_a_docx_source(upload_client, stub_soffice):
    source_id = upload(upload_client, make_docx())
    assert upload_client.get(preview_url(source_id), headers=authorization(2)).status_code == 403
    assert upload_client.get(preview_url(source_id), headers=authorization(3)).status_code == 404
    pdf = upload_client.post(
        UPLOAD_URL, headers=authorization(1), files={"file": ("de.pdf", b"%PDF-1.7\nx", "application/pdf")},
    ).json()["source_file_id"]
    assert upload_client.get(preview_url(pdf), headers=authorization(1)).status_code == 404
    assert upload_client.get(preview_url(999), headers=authorization(1)).status_code == 404
    assert stub_soffice.runs() == []


def test_preview_without_libreoffice_is_503_unavailable(upload_client, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "libreoffice_path", str(tmp_path / "khong-co" / "soffice.exe"))
    source_id = upload(upload_client, make_docx())
    response = upload_client.get(preview_url(source_id), headers=authorization(1))
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "preview_unavailable"
    assert response.json()["detail"]["message"]


def test_preview_timeout_kills_the_process_tree(upload_client, stub_soffice, monkeypatch):
    marker = stub_soffice.directory / "finished.txt"
    monkeypatch.setenv("STUB_SOFFICE_MODE", "hang")
    monkeypatch.setenv("STUB_SOFFICE_SLEEP", "6")
    monkeypatch.setenv("STUB_SOFFICE_MARKER", str(marker))
    monkeypatch.setattr(docx_preview, "PREVIEW_TIMEOUT_SECONDS", 0.5)
    source_id = upload(upload_client, make_docx())

    started = time.monotonic()
    response = upload_client.get(preview_url(source_id), headers=authorization(1))
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "preview_timeout"
    assert time.monotonic() - started < 10
    time.sleep(max(0, 7 - (time.monotonic() - started)))
    assert not marker.exists(), "tiến trình con của soffice vẫn chạy sau khi quá hạn"

    # Khóa đã được trả: lần sau chuyển bình thường.
    monkeypatch.setattr(docx_preview, "PREVIEW_TIMEOUT_SECONDS", 30)
    monkeypatch.setenv("STUB_SOFFICE_MODE", "ok")
    assert upload_client.get(preview_url(source_id), headers=authorization(1)).status_code == 200


def test_preview_is_busy_when_another_conversion_holds_libreoffice(upload_client, stub_soffice, monkeypatch):
    monkeypatch.setattr(libreoffice, "BUSY_WAIT_SECONDS", 0.2)
    source_id = upload(upload_client, make_docx())
    assert libreoffice._SOFFICE_SLOT.acquire(timeout=1)
    try:
        response = upload_client.get(preview_url(source_id), headers=authorization(1))
    finally:
        libreoffice._SOFFICE_SLOT.release()
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "preview_busy"
    assert stub_soffice.runs() == []


def test_preview_rejects_output_that_is_not_pdf(upload_client, stub_soffice, monkeypatch, tmp_path):
    monkeypatch.setenv("STUB_SOFFICE_MODE", "garbage")
    document = make_docx()
    source_id = upload(upload_client, document)
    response = upload_client.get(preview_url(source_id), headers=authorization(1))
    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "preview_invalid"
    assert not (tmp_path / "_derived" / sha256(document).hexdigest() / "preview.pdf").exists()

    monkeypatch.setenv("STUB_SOFFICE_MODE", "fail")
    failed = upload_client.get(preview_url(source_id), headers=authorization(1))
    assert failed.status_code == 422
    assert failed.json()["detail"]["code"] == "preview_failed"


def test_concurrent_preview_requests_convert_once(stub_soffice, monkeypatch, tmp_path):
    monkeypatch.setenv("STUB_SOFFICE_MODE", "slow")
    document = make_docx()
    digest = sha256(document).hexdigest()
    source = tmp_path / "1" / f"{digest}.docx"
    source.parent.mkdir()
    source.write_bytes(document)

    results: list[Path | Exception] = []

    def convert() -> None:
        try:
            results.append(docx_preview_pdf(source, digest, tmp_path / "_derived"))
        except Exception as error:  # noqa: BLE001 - ghi lại để assert bên dưới
            results.append(error)

    threads = [threading.Thread(target=convert) for _ in range(4)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(30)
    assert results == [tmp_path / "_derived" / digest / "preview.pdf"] * 4
    assert len(stub_soffice.runs()) == 1


def test_libreoffice_reads_a_copy_without_external_links(upload_client, stub_soffice, monkeypatch):
    capture = stub_soffice.directory / "seen"
    capture.mkdir()
    monkeypatch.setenv("STUB_SOFFICE_CAPTURE", str(capture))
    source_id = upload(upload_client, make_docx(media={"word/media/image1.wmf": b"wmf" * 50}))
    assert upload_client.get(preview_url(source_id), headers=authorization(1)).status_code == 200

    with ZipFile(capture / "in.docx") as seen:
        rels = seen.read("word/_rels/document.xml.rels").decode()
        document = seen.read("word/document.xml").decode()
        assert seen.read("word/media/image1.wmf") == b"wmf" * 50
    assert "External" not in rels and "example.invalid" not in rels and "attacker" not in rels
    assert 'Target="media/image1.wmf"' in rels
    assert "INCLUDEPICTURE" not in document and "secret.docx" not in document and "INCLUDE" not in document
    # Kết quả đã lưu của trường và các trường vô hại được giữ.
    assert "ảnh" in document and "kết quả cũ" in document
    assert " PAGE " in document and "HYPERLINK" in document


# ----- ảnh WMF/EMF -----
def image_url(source_id: int) -> str:
    return f"{UPLOAD_URL}/{source_id}/docx-image"


def test_wmf_reference_is_converted_in_a_batch_and_cached(upload_client, stub_soffice, tmp_path):
    media = {"word/media/image1.wmf": b"wmf" * 50, "word/media/image1.emf": b"emf" * 50, "word/media/a.png": b"png"}
    document = make_docx(media=media)
    source_id = upload(upload_client, document)
    headers = authorization(1)
    media_cache = tmp_path / "_derived" / sha256(document).hexdigest() / "media"
    # Bản đệm kiểu cũ (cả trang giấy) bị bỏ qua và giữ nguyên trên đĩa.
    media_cache.mkdir(parents=True)
    (media_cache / "image1.wmf.png").write_bytes(b"ban cu")

    response = upload_client.get(image_url(source_id), headers=headers, params={"reference": "word/media/image1.wmf"})
    assert response.status_code == 200
    assert response.headers["Content-Type"] == "image/png"
    with Image.open(io.BytesIO(response.content)) as image:
        # Nền trong suốt của LibreOffice được đặt lên nền trắng.
        assert image.mode == "RGB" and image.getpixel((0, 0)) == (255, 255, 255)
    assert len(stub_soffice.runs()) == 1
    assert sorted(path.name for path in media_cache.iterdir()) == [
        "image1.emf.v3.png", "image1.wmf.png", "image1.wmf.v3.png",
    ]
    assert (media_cache / "image1.wmf.png").read_bytes() == b"ban cu"

    # Cùng lô: ảnh EMF đã có sẵn; gọi lại ảnh WMF cũng không chạy soffice nữa.
    for reference in ("word/media/image1.emf", "word/media/image1.wmf"):
        again = upload_client.get(image_url(source_id), headers=headers, params={"reference": reference})
        assert again.status_code == 200 and again.headers["Content-Type"] == "image/png"
    assert len(stub_soffice.runs()) == 1
    assert upload_client.get(image_url(source_id), headers=authorization(3),
                             params={"reference": "word/media/image1.wmf"}).status_code == 404


def test_unsafe_or_missing_metafile_references_are_rejected(upload_client, stub_soffice):
    source_id = upload(upload_client, make_docx(media={"word/media/image1.wmf": b"wmf" * 50}))
    for reference in (
        "word/media/../image1.wmf", "word/image1.wmf", "word/media/a\\..\\..\\image1.wmf",
        "word/media/sub/image1.wmf", "/word/media/image1.wmf", "word/media/khong-co.wmf",
    ):
        response = upload_client.get(image_url(source_id), headers=authorization(1), params={"reference": reference})
        assert response.status_code == 404, reference
    assert stub_soffice.runs() == []


def test_metafile_without_any_converter_is_503(upload_client, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "libreoffice_path", str(tmp_path / "khong-co" / "soffice"))
    monkeypatch.setattr(docx_images, "gdi_available", lambda: False)
    source_id = upload(upload_client, make_docx(media={"word/media/image1.wmf": b"wmf" * 50}))
    response = upload_client.get(
        image_url(source_id), headers=authorization(1), params={"reference": "word/media/image1.wmf"},
    )
    assert response.status_code == 503
    assert response.json()["detail"]["code"] == "preview_unavailable"


def placeable_wmf() -> bytes:
    """WMF có header Aldus: khung 1 x 0,5 inch, một hình chữ nhật đen ở giữa."""
    records = b"".join([
        struct.pack("<IHhh", 5, 0x020B, 0, 0),  # SETWINDOWORG
        struct.pack("<IHhh", 5, 0x020C, 720, 1440),  # SETWINDOWEXT (y, x)
        struct.pack("<IHHIH", 7, 0x02FC, 0, 0x000000, 0),  # CREATEBRUSHINDIRECT đen
        struct.pack("<IHH", 4, 0x012D, 0),  # SELECTOBJECT
        struct.pack("<IHhhhh", 7, 0x041B, 540, 1080, 180, 360),  # RECTANGLE (bottom, right, top, left)
        struct.pack("<IH", 3, 0x0000),  # EOF
    ])
    header = struct.pack("<HHHIHIH", 1, 9, 0x0300, (18 + len(records)) // 2, 1, 7, 0)
    aldus = struct.pack("<IHhhhhHI", 0x9AC6CDD7, 0, 0, 0, 1440, 720, 1440, 0)
    checksum = 0
    for (word,) in struct.iter_unpack("<H", aldus):
        checksum ^= word
    return aldus + struct.pack("<H", checksum) + header + records


@pytest.mark.skipif(sys.platform != "win32", reason="GDI chỉ có trên Windows")
def test_wmf_is_drawn_with_windows_gdi_when_libreoffice_is_missing(upload_client, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "libreoffice_path", str(tmp_path / "khong-co" / "soffice.exe"))
    document = make_docx(media={"word/media/image1.wmf": placeable_wmf()})
    source_id = upload(upload_client, document)
    response = upload_client.get(
        image_url(source_id), headers=authorization(1), params={"reference": "word/media/image1.wmf"},
    )
    assert response.status_code == 200 and response.headers["Content-Type"] == "image/png"
    with Image.open(io.BytesIO(response.content)) as image:
        # Khung 1 x 0,5 inch ở 192 dpi là 192 x 96; hình chữ nhật khoảng 96 x 48 ở giữa (GDI có thể bỏ cạnh
        # phải/dưới), cắt sát và chừa lề 4 px.
        assert abs(image.width - 104) <= 1 and abs(image.height - 56) <= 1
        assert image.getpixel((0, 0)) == (255, 255, 255)
        assert image.getpixel((4, 4)) == (0, 0, 0) and image.getpixel((image.width - 5, image.height - 5)) == (0, 0, 0)
    assert (tmp_path / "_derived" / sha256(document).hexdigest() / "media" / "image1.wmf.v3.png").is_file()


def libreoffice_pdf(page_points: tuple[int, int], ink_points: tuple[int, int]) -> bytes:
    """PDF vector kiểu LibreOffice: một trang, hình chữ nhật đen tô kín ở giữa (đơn vị point)."""
    width, height = page_points
    content = b""
    if ink_points != (0, 0):
        left, bottom = (width - ink_points[0]) / 2, (height - ink_points[1]) / 2
        content = f"0 g {left} {bottom} {ink_points[0]} {ink_points[1]} re f".encode()
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {width} {height}] /Contents 4 0 R >>".encode(),
        b"<< /Length %d >>\nstream\n" % len(content) + content + b"\nendstream",
    ]
    output = bytearray(b"%PDF-1.4\n")
    offsets = []
    for number, body in enumerate(objects, start=1):
        offsets.append(len(output))
        output += b"%d 0 obj\n" % number + body + b"\nendobj\n"
    xref = len(output)
    output += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objects) + 1)
    output += b"".join(b"%010d 00000 n \n" % offset for offset in offsets)
    output += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objects) + 1, xref)
    return bytes(output)


def test_placeable_wmf_frame_is_enlarged_before_libreoffice():
    original = placeable_wmf()
    converted, enlarged = docx_images._libreoffice_input(original)
    # Khung 1 x 0,5 inch được khai thành 4 x 2 inch, phần vẽ giữ nguyên, checksum Aldus vẫn đúng.
    assert enlarged == 4.0 and converted[22:] == original[22:]
    assert docx_images.metafile_pixel_size(converted) == (768, 384, 192.0)
    checksum = 0
    for (word,) in struct.iter_unpack("<H", converted[:20]):
        checksum ^= word
    assert struct.unpack_from("<H", converted, 20)[0] == checksum
    assert docx_images._libreoffice_input(b"wmf" * 50) == (b"wmf" * 50, 1.0)


@pytest.mark.parametrize(
    ("ink_points", "metafile", "enlarged", "expected_size"),
    [
        # Khung đã phóng 4 lần thành 288 x 144 pt; chữ có khoảng trống quanh nét nên nét vẽ chỉ 48 x 72 pt.
        # Cỡ thật 12 x 18 pt = 32 x 48 px ở 192 dpi (cộng lề 4 px), không bị kéo cho vừa khung 192 x 96.
        ((48, 72), "placeable", 4.0, (40, 56)),
        # LibreOffice vẫn tự phóng (nét vẽ 300 x 150 pt vượt khung 1 x 0,5 inch): co về vừa khung 192 x 96.
        ((300, 150), "placeable", 1.0, (200, 104)),
        # Không đọc được header: giữ cỡ trong PDF, 30 x 15 pt = 80 x 40 px.
        ((30, 15), "unknown", 1.0, (88, 48)),
        # Trang trắng trơn: ô trắng nhỏ, không lỗi.
        ((0, 0), "placeable", 4.0, (16, 16)),
    ],
)
def test_libreoffice_pdf_is_trimmed_at_true_size(ink_points, metafile, enlarged, expected_size):
    data = placeable_wmf() if metafile == "placeable" else b"wmf" * 50
    png = docx_images._render_libreoffice_pdf(libreoffice_pdf((400, 300), ink_points), data, enlarged)
    with Image.open(io.BytesIO(png)) as image:
        assert image.mode == "RGB"
        assert abs(image.width - expected_size[0]) <= 1 and abs(image.height - expected_size[1]) <= 1
        assert image.getpixel((0, 0)) == (255, 255, 255)
        if ink_points != (0, 0):
            assert image.getpixel((image.width // 2, image.height // 2)) == (0, 0, 0)


def test_batch_sends_enlarged_frame_and_renders_with_that_factor(upload_client, stub_soffice, monkeypatch):
    capture = stub_soffice.directory / "seen"
    capture.mkdir()
    monkeypatch.setenv("STUB_SOFFICE_CAPTURE", str(capture))
    factors = []
    render = docx_images._render_libreoffice_pdf

    def recording_render(pdf, metafile, enlarged):
        factors.append(enlarged)
        return render(pdf, metafile, enlarged)

    monkeypatch.setattr(docx_images, "_render_libreoffice_pdf", recording_render)
    metafile = placeable_wmf()
    source_id = upload(upload_client, make_docx(media={"word/media/image1.wmf": metafile}))
    response = upload_client.get(
        image_url(source_id), headers=authorization(1), params={"reference": "word/media/image1.wmf"},
    )
    assert response.status_code == 200
    # soffice nhận khung 4 x 2 inch (1440 đơn vị, 360 đơn vị/inch), phần vẽ giữ nguyên; lúc dựng bù đúng hệ số 4.
    sent = (capture / "m0.wmf").read_bytes()
    assert struct.unpack_from("<H", sent, 14)[0] == 360 and sent[22:] == metafile[22:]
    assert factors == [4.0]


def test_pdfium_is_only_used_while_holding_the_module_lock(monkeypatch):
    import pypdfium2

    opened = []
    real_document = pypdfium2.PdfDocument

    def checking_document(*args, **kwargs):
        opened.append(docx_images._PDFIUM_LOCK.locked())
        return real_document(*args, **kwargs)

    monkeypatch.setattr(pypdfium2, "PdfDocument", checking_document)
    docx_images._render_libreoffice_pdf(libreoffice_pdf((400, 300), (48, 72)), placeable_wmf(), 4.0)
    assert opened == [True] and not docx_images._PDFIUM_LOCK.locked()


def test_broken_libreoffice_pdf_is_a_value_error():
    with pytest.raises(ValueError):
        docx_images._render_libreoffice_pdf(b"%PDF-1.4\n% stub\n", placeable_wmf(), 1.0)


@pytest.mark.skipif(sys.platform != "win32", reason="So với GDI chỉ có trên Windows")
def test_real_libreoffice_matches_gdi_size(tmp_path, monkeypatch):
    """Có LibreOffice thật thì nét vẽ phải gần bằng bản GDI (cỡ như Word), kể cả khung nhỏ hơn 1 inch."""
    monkeypatch.setattr(settings, "libreoffice_path", "")
    if libreoffice.find_soffice() is None:
        pytest.skip("Máy chưa cài LibreOffice")
    metafile = placeable_wmf()
    source = tmp_path / "de.docx"
    source.write_bytes(make_docx(media={"word/media/image1.wmf": metafile}))
    png, _ = docx_images.read_docx_image(source, "word/media/image1.wmf", tmp_path / "_derived")
    with Image.open(io.BytesIO(png)) as image:
        produced = docx_images._ink_box(image.convert("RGB"))
    expected = docx_images._ink_box(docx_images._flattened_image(docx_images.render_metafile_with_gdi(metafile)))
    for axis in (0, 1):
        size, reference = produced[axis + 2] - produced[axis], expected[axis + 2] - expected[axis]
        assert abs(size - reference) <= max(2, reference * 0.1), (produced, expected)


# ----- phòng thi học sinh -----
@pytest.mark.parametrize("inside_table", [False, True])
def test_student_room_serves_converted_formula_only_when_referenced(stub_soffice, tmp_path, inside_table):
    document = make_docx(media={"word/media/image1.wmf": b"wmf" * 50, "word/media/image2.wmf": b"two" * 50})
    digest = sha256(document).hexdigest()
    (tmp_path / "7").mkdir()
    (tmp_path / "7" / f"{digest}.docx").write_bytes(document)
    formula = {"kind": "formula", "latex": "", "ref": "word/media/image1.wmf"}
    block = {"kind": "table", "rows": [[[formula]]]} if inside_table else formula
    paper = SimpleNamespace(structure={"sections": [{"questions": [{"content": {"stem": [block], "options": {}}}]}]})
    source = SimpleNamespace(kind="docx", owner_id=7, storage_path=f"7/{digest}.docx")
    service = StudentRoomService(repository=None, attempts=None, storage_root=tmp_path)
    service._attempt_paper_and_source = lambda claims: (paper, source)
    claims = AttemptClaims(attempt_id=1, student_id=2)

    data, media_type = service.paper_image(claims, "word/media/image1.wmf")
    assert media_type == "image/png" and data.startswith(b"\x89PNG")
    with pytest.raises(ExamNotFound):
        service.paper_image(claims, "word/media/image2.wmf")
    assert StudentQuestionBlock(**formula).ref == "word/media/image1.wmf"
    assert StudentQuestionBlock(kind="image", ref="word/media/x.svg").ref == ""


@pytest.mark.parametrize(
    "conversion_error",
    [exceptions.OfficeConverterBusy, exceptions.OfficeConverterTimeout],
)
def test_student_room_can_retry_after_transient_formula_conversion_error(
    upload_client, stub_soffice, tmp_path, monkeypatch, conversion_error,
):
    reference = "word/media/image1.wmf"
    document = make_docx(media={reference: b"wmf" * 50})
    digest = sha256(document).hexdigest()
    source_directory = tmp_path / "7"
    source_directory.mkdir()
    (source_directory / f"{digest}.docx").write_bytes(document)
    image = {"kind": "formula", "ref": reference}
    paper = SimpleNamespace(structure={"sections": [{"questions": [{"content": {"stem": [image]}}]}]})
    source = SimpleNamespace(kind="docx", owner_id=7, storage_path=f"7/{digest}.docx")
    service = StudentRoomService(repository=None, attempts=None, storage_root=tmp_path)
    monkeypatch.setattr(service, "_attempt_paper_and_source", lambda claims: (paper, source))
    monkeypatch.setitem(app.dependency_overrides, get_room_service, lambda: service)
    token = issue_attempt_token(attempt_id=1, student_id=2, deadline_at=center_local_now() + timedelta(minutes=20))
    headers = {"Authorization": f"Bearer {token}"}
    url = "/student/exams/attempts/1/paper-image"

    def temporarily_unavailable(*args, **kwargs):
        raise conversion_error()

    with monkeypatch.context() as failed_conversion:
        failed_conversion.setattr(docx_images, "run_soffice", temporarily_unavailable)
        response = upload_client.get(url, headers=headers, params={"reference": reference})
        assert response.status_code == 503
        assert response.json()["detail"]["code"] == conversion_error.code

    for _ in range(2):
        response = upload_client.get(url, headers=headers, params={"reference": reference})
        assert response.status_code == 200
        assert response.headers["Content-Type"] == "image/png"
        assert response.content.startswith(b"\x89PNG")
    assert len(stub_soffice.runs()) == 1


# ----- dọn bản dựng -----
def test_cleanup_removes_derived_files_whose_source_is_gone(tmp_path):
    known, gone, fresh = "a" * 64, "b" * 64, "c" * 64
    derived = tmp_path / "_derived"
    for name in (known, gone, fresh, "not-a-sha"):
        (derived / name).mkdir(parents=True)
    stale_work = derived / known / "tmp123"
    stale_work.mkdir()
    old = time.time() - 3 * 86_400
    for path in (derived / gone, derived / "not-a-sha", stale_work, derived / known):
        os.utime(path, (old, old))

    found = derived_orphans(tmp_path, {known}, grace_seconds=3600)
    assert sorted(found) == sorted([derived / gone, stale_work])
