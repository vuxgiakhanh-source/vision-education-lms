from compression import zstd
from random import Random

import pytest
from fastapi import Request

from app.core.config import settings
from app.modules.exams.source_files.responses import accepts_zstd, compressed_pdf
from app.modules.exams.student.room import router


@pytest.mark.parametrize("encoding, partial, accepted", [
    ("gzip, deflate, br, zstd", False, True),
    ("ZSTD; q=1.0", False, True),
    ("zstd;q=0, gzip", False, False),
    ("zstd", True, False),
    ("gzip", False, False),
])
def test_pdf_encoding(encoding, partial, accepted):
    headers = [(b"accept-encoding", encoding.encode())]
    if partial:
        headers.append((b"range", b"bytes=0-255"))
    assert accepts_zstd(Request({"type": "http", "headers": headers})) is accepted


def test_pdf_batch_keeps_permissions_and_original_bytes(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "exam_source_storage_root", tmp_path)
    monkeypatch.setattr(settings, "exam_file_accel_prefix", "/protected/")
    path = tmp_path / "exam.pdf"
    raw = b"%PDF-1.4\n" + Random(1).randbytes(180000) * 5
    path.write_bytes(raw)
    monkeypatch.setattr(router, "_pdf_files", lambda *_: {(1, 2): path, (2, 3): path, (3, 4): "denied"})
    batch = router._pdf_responses(None, set(), 1, True)
    first, second = batch[1, 2], batch[2, 3]
    assert first is not second and first.body is second.body
    assert batch[3, 4] == "denied" and (4, 5) not in batch
    assert first.headers["content-encoding"] == "zstd"
    assert first.headers["cache-control"] == "private, no-store"
    assert first.headers["vary"] == "Accept-Encoding"
    assert zstd.decompress(first.body) == path.read_bytes() == raw
    plain = router._pdf_responses(None, set(), 1, False)[1, 2]
    assert "content-encoding" not in plain.headers
    assert plain.headers["x-accel-redirect"] == "/protected/exam.pdf"
    assert compressed_pdf(path) is first.body
    monkeypatch.setattr(router, "_pdf_files", lambda *_: {})
    assert not router._pdf_responses(None, {(1, 2)}, 1, True)
    replacement = tmp_path / "new.pdf"
    replacement.write_bytes(b"A" * len(raw))
    replacement.replace(path)
    assert zstd.decompress(compressed_pdf(path)) == b"A" * len(raw)
    path.write_bytes(Random(2).randbytes(180000))
    assert compressed_pdf(path) is None
    assert compressed_pdf(tmp_path / "missing.pdf") is None
