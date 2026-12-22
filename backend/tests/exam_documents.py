"""Synthetic DOCX and PDF builders shared by exam and material tests."""
import io
import zipfile
from xml.sax.saxutils import escape

NS = (
    'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
    'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" '
    'xmlns:v="urn:schemas-microsoft-com:vml" '
    'xmlns:o="urn:schemas-microsoft-com:office:office" '
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
)
RELS = (
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rId1" Type="x" Target="media/image1.wmf"/>'
    '<Relationship Id="rId2" Type="x" Target="media/image2.png"/>'
    "</Relationships>"
)


# ----- dựng tệp Word thử -----
def run(text: str, mark: str = "", bold: bool = False) -> str:
    rpr = ""
    if bold:
        rpr += "<w:b/>"
    if "H" in mark:
        rpr += '<w:highlight w:val="yellow"/>'
    if "U" in mark:
        rpr += '<w:u w:val="single"/>'
    rpr = f"<w:rPr>{rpr}</w:rPr>" if rpr else ""
    return f'<w:r>{rpr}<w:t xml:space="preserve">{escape(text)}</w:t></w:r>'


def tab() -> str:
    return "<w:r><w:tab/></w:r>"


def eq(mark: str = "", rid: str = "rId1") -> str:
    rpr = '<w:rPr><w:highlight w:val="yellow"/></w:rPr>' if "H" in mark else ""
    return (
        f"<w:r>{rpr}<w:object><v:shape><v:imagedata r:id=\"{rid}\"/></v:shape>"
        '<o:OLEObject ProgID="Equation.DSMT4"/></w:object></w:r>'
    )


def p(*runs: str) -> str:
    return f"<w:p>{''.join(runs)}</w:p>"


def table() -> str:
    return "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr></w:tbl>"


def make_docx(*body: str, extra_files: dict[str, bytes] | None = None, document_xml: str | None = None) -> bytes:
    xml = document_xml or f'<?xml version="1.0" encoding="UTF-8"?><w:document {NS}><w:body>{"".join(body)}</w:body></w:document>'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("word/document.xml", xml)
        zf.writestr("word/_rels/document.xml.rels", RELS)
        for name, content in (extra_files or {}).items():
            zf.writestr(name, content)
    return buf.getvalue()


def opts(a: str = "", b: str = "", c: str = "", d: str = "") -> str:
    """Một dòng 4 phương án, mỗi tham số là mark của phương án đó."""
    return p(
        tab(), run("A. "), run("một", a), tab(), run("B. "), run("hai", b),
        tab(), run("C. "), run("ba", c), tab(), run("D. "), run("bốn", d),
    )


def make_pdf(pages: list[list[str]]) -> bytes:
    """PDF tối thiểu, mỗi dòng ở một chỗ riêng cách nhau 30 điểm (chữ Helvetica, chỉ dùng ASCII/Latin-1)."""
    objects: list[bytes] = []

    def add(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    catalog = add(b"")
    pages_obj = add(b"")
    font = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    page_ids = []
    for lines in pages:
        ops = ["BT", "/F1 12 Tf"]
        y = 780
        for line in lines:
            safe = line.encode("cp1252").replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")
            ops.append(f"1 0 0 1 72 {y} Tm".encode())
            ops.append(b"(" + safe + b") Tj")
            y -= 30
        ops.append("ET")
        stream = b"\n".join(o if isinstance(o, bytes) else o.encode() for o in ops)
        content = add(b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream")
        page_ids.append(add(f"<< /Type /Page /Parent {pages_obj} 0 R /MediaBox [0 0 595 842] /Contents {content} 0 R /Resources << /Font << /F1 {font} 0 R >> >> >>".encode()))
    objects[catalog - 1] = f"<< /Type /Catalog /Pages {pages_obj} 0 R >>".encode()
    kids = " ".join(f"{i} 0 R" for i in page_ids)
    objects[pages_obj - 1] = f"<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>".encode()

    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root {catalog} 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return bytes(out)
