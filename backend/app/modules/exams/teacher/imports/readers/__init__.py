"""Bộ đọc đề: nhận dạng định dạng theo nội dung rồi đọc ra ParsedDocument."""

from __future__ import annotations

from app.modules.exams.source_files.safety import (
    LEGACY_OFFICE_MESSAGE,
    UNSUPPORTED_MESSAGE,
    XLSX_MESSAGE,
    UnsafeFileError,
    UnsupportedFormatError,
    detect_format,
)

from .model import ParsedDocument

__all__ = ["read_exam", "ParsedDocument", "UnsafeFileError", "UnsupportedFormatError"]


def read_exam(data: bytes, source_name: str = "") -> ParsedDocument:
    """Đọc tệp đề theo nội dung (không tin đuôi tệp). Ném UnsafeFileError hoặc UnsupportedFormatError."""
    kind = detect_format(data)
    if kind == "docx":
        from .docx_reader import read_docx

        return read_docx(data, source_name)
    if kind == "pdf":
        from .pdf_reader import read_pdf

        return read_pdf(data, source_name)
    if kind == "doc":
        raise UnsupportedFormatError(LEGACY_OFFICE_MESSAGE)
    if kind == "xlsx":
        raise UnsupportedFormatError(XLSX_MESSAGE)
    raise UnsupportedFormatError(UNSUPPORTED_MESSAGE)
