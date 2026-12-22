"""Đọc đề PDF thành ParsedDocument.

Chữ trích từ PDF dễ sai ký hiệu toán và thứ tự, nên chữ chỉ dùng để ĐỊNH VỊ: tìm "Câu n", tiêu đề phần
và số câu đề tự khai. Nội dung hiển thị cho học sinh phải là ảnh cắt từ trang (render_page).
Đáp án trong PDF chưa được đọc tự động: mọi câu để "missing" cho cô nhập.

Dùng pdfminer.six (định vị) và pypdfium2 (đếm trang, dựng ảnh), không dùng PyMuPDF vì giấy phép AGPL.
"""

from __future__ import annotations

import io
import re
import unicodedata

from app.modules.exams.source_files.safety import MAX_FILE_BYTES, UnsafeFileError

from .answer_text import (
    RE_CHOSEN,
    RE_SHORT_ANSWER_ANYWHERE,
    short_answer_value,
    tf_verdict,
)
from .headings import (
    RE_FIRST_PART,
    UNTITLED_SECTION,
    exam_heading_number,
    infer_untitled_first_part,
    section_kind,
)
from .model import Answer, Block, ParsedDocument, Question, Section
from .validators import validate

MAX_PAGES = 200
MIN_CHARS_FOR_TEXT_PAGE = 30
SCANNED_PDF_ADVICE = (
    "Nếu có tệp Word gốc, hãy tải tệp .docx; hoặc mở tệp Word và chọn Lưu thành PDF (không chụp hay quét giấy). "
    "Nếu chỉ có bản quét, cô khai phiếu và nhập đáp án tay."
)
SCANNED_PDF_MESSAGE = "PDF là ảnh quét hoặc ảnh chụp, không có lớp chữ nên không đọc được câu hỏi. " + SCANNED_PDF_ADVICE

RE_SECTION = re.compile(r"^\s*PH[ẦA]N\s+([IVX]+|\d+)\b", re.IGNORECASE)
RE_DECLARED = re.compile(r"từ\s+câu\s*(\d+)\s*(?:đến|tới|-)\s*(?:câu\s*)?(\d+)", re.IGNORECASE)
RE_QUESTION = re.compile(r"^\s*C[âa]u\s*(\d+)(?:\s*[.:)]|\s*$|(?=[^\W\d_])|(?=	))", re.IGNORECASE)


def _norm(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def _section_kind(title: str):
    return section_kind(title)


# ----- dấu tô màu của cô trên PDF -----
# Word xuất phần tô nền (highlight) thành hình chữ nhật màu đặc nằm sau chữ. Chỉ nhận màu rõ (bão hòa) để không
# lẫn với đường kẻ bảng, gạch chân hay nền xám.
RE_OPTION_LABEL = re.compile(r"(?:^|(?<=\s))([A-D])\s*[.)]")
RE_STATEMENT_LABEL = re.compile(r"(?:^|(?<=\s))([a-d])\s*\)")


def _is_saturated(color) -> bool:
    values = list(color) if isinstance(color, (list, tuple)) else [color]
    if len(values) != 3 or not all(isinstance(v, (int, float)) for v in values):
        return False
    return max(values) - min(values) >= 0.35


def _colored_rects(layout) -> list[tuple[float, float, float, float]]:
    from pdfminer.layout import LTCurve, LTFigure, LTRect

    found: list[tuple[float, float, float, float]] = []

    def walk(objects) -> None:
        for obj in objects:
            if isinstance(obj, (LTRect, LTCurve)) and obj.fill and _is_saturated(obj.non_stroking_color):
                found.append(obj.bbox)
            elif isinstance(obj, LTFigure):
                walk(obj)

    walk(layout)
    return found


def _line_chars(line) -> tuple[str, list]:
    """Chữ của dòng và đối tượng ký tự ứng với từng vị trí (None cho khoảng trắng do pdfminer chèn)."""
    from pdfminer.layout import LTChar

    text: list[str] = []
    objects: list = []
    for child in line:
        piece = child.get_text()
        for ch in piece:
            text.append(ch)
            objects.append(child if isinstance(child, LTChar) else None)
    return _norm("".join(text)), objects


def _collect_labels(line, page_no: int, height: float, out: list) -> None:
    """Nhãn phương án A.–D. và ý a)–d) trên dòng: (nhãn, trang, top, x0, x1, y0, y1)."""
    text, objects = _line_chars(line)
    for pattern in (RE_OPTION_LABEL, RE_STATEMENT_LABEL):
        for match in pattern.finditer(text):
            obj = objects[match.start(1)] if match.start(1) < len(objects) else None
            if obj is not None:
                out.append((match.group(1), page_no, round(height - obj.y1, 1), obj.x0, obj.x1, obj.y0, obj.y1))


def _assign_marks(doc: ParsedDocument, labels: list, rects_by_page: dict, widths: dict) -> dict[int, set[str]]:
    """Gán nhãn vào câu theo vị trí (câu gần nhất phía trên), rồi đánh dấu nhãn có vùng phương án bị tô màu.

    Vùng của một phương án: từ nhãn tới nhãn kế tiếp cùng hàng (hoặc mép phải trang), cao bằng dòng chữ. Cô hay
    tô phần nội dung phương án chứ không tô chữ cái nhãn, nên chỉ xét nhãn thì bỏ sót.
    """
    starts = sorted(((q.page or 0, q.top or 0.0, i, q) for i, q in enumerate(doc.questions)), key=lambda t: t[:3])
    seen: dict[int, set[str]] = {}
    for label, page, top, x0, x1, y0, y1 in labels:
        owner = None
        for q_page, q_top, _, q in starts:
            if (q_page, q_top) <= (page, top + 1):
                owner = q
            else:
                break
        if owner is None:
            continue
        seen.setdefault(id(owner), set()).add(label)
        same_row = [l for l in labels if l[1] == page and l[0] != label and abs(l[5] - y0) < 3 and l[3] > x1]
        right = min((l[3] for l in same_row), default=widths.get(page, x1 + 400))
        for r in rects_by_page.get(page, []):
            overlaps_x = r[0] < right - 1 and r[2] > x0 - 2
            if r[3] - r[1] <= 2.5:
                # Gạch chân màu (cao 1–2pt) nằm ngay dưới chân chữ của nhãn hoặc nội dung phương án.
                hit = y0 - 5 <= r[3] <= y0 + 2
            else:
                # Tô nền: vùng màu phủ phần lớn chiều cao dòng.
                hit = min(r[3], y1) - max(r[1], y0) > 0.4 * (y1 - y0)
            if overlaps_x and hit and label not in owner.marked:
                owner.marked.append(label)
    return seen


def _collect_inline(text: str, question: Question, inline: dict[int, Question]) -> None:
    """Lời giải nằm ngay sau câu ("Chọn D", "Đáp án: 8", "a) Sai"): gom vào một câu bóng để đối chiếu sau."""
    shadow = inline.setdefault(id(question), Question(number=question.number, kind=question.kind))
    if (verdict := tf_verdict(text)) and question.kind in ("true_false", "unknown"):
        # Dòng "a) ..." của chính đề cũng khớp mẫu nếu ý viết "a) Sai số ..."; chỉ nhận khi đã có dòng "Lời giải".
        if shadow.solution_text:
            shadow.solution_statements[verdict[0]] = verdict[1]
        return
    if RE_SOLUTION_LINE.match(text):
        shadow.solution_text = "có"
    if (chosen := RE_CHOSEN.search(text)) and question.kind in ("multiple_choice", "unknown"):
        shadow.solution_choice = chosen.group(1)
    if question.kind in ("short_answer", "unknown") and (short := RE_SHORT_ANSWER_ANYWHERE.search(text)):
        if short.group(1).strip(" .;,:"):
            value, flag, message = short_answer_value(short.group(1))
            if value is not None:
                shadow.answer = Answer("suggested", value, ["solution"], message)
            if flag:
                shadow.add_flag(flag, message, "info" if flag == "answer_unit_removed" else "error")


def _apply_inline(doc: ParsedDocument, inline: dict[int, Question]) -> int:
    """Đối chiếu lời giải ngay sau từng câu với đáp án đã có (dấu tô); khác nhau thì là xung đột cho cô quyết."""
    filled = 0
    for q in doc.questions:
        s = inline.get(id(q))
        if s is None:
            continue
        if q.kind == "multiple_choice" and s.solution_choice:
            value = s.solution_choice
        elif q.kind == "true_false" and set(s.solution_statements) == set("abcd"):
            value = dict(sorted(s.solution_statements.items()))
        elif q.kind == "short_answer" and s.answer.status == "suggested":
            value = s.answer.value
            for flag in s.flags:
                q.add_flag(flag.code, flag.message, flag.severity)
        else:
            continue
        _merge_solution(q, value, "Một nguồn (lời giải ngay sau câu).")
        filled += 1
    return filled


def _merge_solution(q: Question, value, single_note: str) -> None:
    """Gộp đáp án đọc từ lời giải với đáp án đã có (dấu tô màu). Khác nhau thì là xung đột cho cô quyết.

    Đúng/sai: dấu tô chỉ cho biết ý nào Đúng, ý không thấy tô bị coi là Sai nên luôn mang cờ
    pdf_unmarked_means_false. Cờ chỉ được gỡ khi lời giải, một nguồn độc lập, cho đủ kết luận từng ý và trùng khớp.
    """
    current = q.answer
    if current.status == "conflict":
        # Đã xung đột (ví dụ nhiều phương án được tô): giữ nguyên để cô quyết, chỉ ghi thêm điều lời giải nói.
        if "solution" not in current.sources:
            q.answer = Answer("conflict", current.value, [*current.sources, "solution"], f"{current.note} Lời giải ghi {value}.")
        return
    if current.status == "suggested" and current.value != value:
        q.answer = Answer("conflict", current.value, [*current.sources, "solution"],
                          f"Dấu tô màu cho {current.value} nhưng lời giải ghi {value}.")
        q.add_flag("answer_sources_disagree", q.answer.note)
    elif current.status == "suggested":
        sources = current.sources if "solution" in current.sources else [*current.sources, "solution"]
        q.answer = Answer("suggested", value, sources, "Các nguồn khớp nhau.")
        if "highlight" in sources:
            q.flags = [f for f in q.flags if f.code != "pdf_unmarked_means_false"]
    else:
        q.answer = Answer("suggested", value, ["solution"], single_note)


RE_SOLUTION_LINE = re.compile(r"^\s*(?:Lời\s*giải|Hướng\s*dẫn(?:\s*giải)?|Giải)\b", re.IGNORECASE)


def _infer_kinds(doc: ParsedDocument, seen: dict[int, set[str]]) -> None:
    """Câu không có tiêu đề phần (đề vào thẳng "Câu 1") thì suy loại từ nhãn phương án đọc được trên trang.

    Đủ A–D là trắc nghiệm, đủ a)–d) là đúng/sai. Không đủ nhãn thì giữ "unknown" cho cô chọn, không đoán.
    """
    for section in doc.sections:
        inferred = False
        for q in section.questions:
            if q.kind != "unknown":
                continue
            labels = seen.get(id(q), set())
            if set("ABCD") <= labels:
                q.kind = "multiple_choice"
            elif set("abcd") <= labels:
                q.kind = "true_false"
            else:
                continue
            q.add_flag("kind_inferred", "Không có tiêu đề phần; loại câu suy ra từ nhãn phương án. Cô kiểm lại.", "info")
            inferred = True
        if inferred and section.kind == "unknown":
            section.add_flag("section_inferred", "Không có tiêu đề phần; loại câu suy ra từ nội dung. Cô kiểm lại ranh giới phần.")
            kinds = {q.kind for q in section.questions}
            if len(kinds) == 1 and "unknown" not in kinds:
                section.kind = kinds.pop()


def _decide_marked(doc: ParsedDocument, seen: dict[int, set[str]]) -> int:
    """Đáp án từ dấu tô màu: trắc nghiệm đúng một phương án được tô; đúng/sai ý được tô là đúng."""
    decided = 0
    for q in doc.questions:
        labels = seen.get(id(q), set())
        marked_mc = [m for m in q.marked if m in "ABCD"]
        marked_tf = [m for m in q.marked if m in "abcd"]
        if q.kind in ("multiple_choice", "unknown") and marked_mc:
            if len(marked_mc) == 1:
                q.kind = "multiple_choice"
                q.answer = Answer("suggested", marked_mc[0], ["highlight"], "Một nguồn (phương án được tô màu trên PDF).")
                decided += 1
            else:
                q.answer = Answer("conflict", None, ["highlight"], f"Nhiều phương án được tô màu: {', '.join(marked_mc)}.")
                q.add_flag("multiple_marked", q.answer.note)
        elif q.kind in ("true_false", "unknown") and marked_tf and set("abcd") <= labels:
            q.kind = "true_false"
            q.answer = Answer("suggested", {label: label in marked_tf for label in "abcd"}, ["highlight"],
                              "Quy ước: ý được tô màu là đúng, ý không tô là sai (chưa xác nhận với cô).")
            # Mức error: trên PDF, dấu đặt trên ảnh công thức có thể không hiện ra (đã gặp ở Mã đề 101, câu 2 ý d),
            # nên "không thấy tô" chưa chắc là Sai. Cô phải kiểm từng ý.
            q.add_flag("pdf_unmarked_means_false", "Ý không thấy tô màu được coi là Sai; trên PDF dấu tô trên công thức có thể bị mất, cô kiểm từng ý.")
            decided += 1
    return decided


# Tiêu đề phần đáp án/lời giải viết hoa, thường đứng sau dòng "HẾT" của đề. Không dừng ở "HẾT" vì một tệp có thể
# chứa nhiều đề nối nhau, mỗi đề có "HẾT" riêng. Chỉ nhận chữ hoa để không lẫn với "Lời giải" sau từng câu.
RE_SOLUTION_PART = re.compile(
    r"^\s*(?:ĐÁP\s+ÁN\s+VÀ\s+(?:LỜI\s+GIẢI|HƯỚNG\s+DẪN)|LỜI\s+GIẢI\s+(?:THAM\s+KHẢO|CHI\s+TIẾT)"
    r"|HƯỚNG\s+DẪN\s+(?:GIẢI|CHẤM)|BẢNG\s+ĐÁP\s+ÁN)\b"
)


def _apply_solution_answers(doc: ParsedDocument, solution: list[Section], solution_page: int) -> int:
    """Gợi ý đáp án từ phần lời giải nếu cấu trúc phần lời giải khớp đúng đề (cùng số phần, cùng số câu).

    Không khớp thì không gán gì: gán lệch một câu là chấm sai cả loạt. Trả số câu đã có gợi ý.
    """
    shape = [[q.number for q in s.questions] for s in doc.sections]
    if [[q.number for q in s.questions] for s in solution] != shape:
        doc.add_flag(
            "solution_unaligned",
            f"Phần lời giải (từ trang {solution_page}) không khớp cấu trúc đề nên chưa dùng để gợi ý đáp án.",
            "info",
        )
        return 0
    filled = 0
    for section, solved in zip(doc.sections, solution, strict=True):
        if section.kind == "unknown" and solved.kind != "unknown":
            section.kind = solved.kind
            for q in section.questions:
                q.kind = solved.kind
        for q, s in zip(section.questions, solved.questions, strict=True):
            if q.kind == "multiple_choice" and s.solution_choice:
                value = s.solution_choice
            elif q.kind == "true_false" and set(s.solution_statements) == set("abcd"):
                value = dict(sorted(s.solution_statements.items()))
            elif q.kind == "short_answer" and s.answer.status == "suggested":
                value = s.answer.value
                for flag in s.flags:
                    q.add_flag(flag.code, flag.message, flag.severity)
            else:
                continue
            _merge_solution(q, value, "Một nguồn (lời giải trong tệp PDF).")
            filled += 1
    return filled


def _page_count(data: bytes) -> int:
    import pypdfium2 as pdfium

    try:
        pdf = pdfium.PdfDocument(data)
    except Exception as exc:  # pypdfium2 ném PdfiumError với nhiều loại lỗi
        message = str(exc).lower()
        if "password" in message:
            raise UnsafeFileError("PDF có mật khẩu, không đọc được.") from exc
        raise UnsafeFileError("PDF bị hỏng hoặc không đọc được.") from exc
    try:
        return len(pdf)
    finally:
        pdf.close()


def read_pdf(data: bytes, source_name: str = "") -> ParsedDocument:
    from pdfminer.high_level import extract_pages
    from pdfminer.layout import LAParams, LTTextContainer, LTTextLine

    if len(data) > MAX_FILE_BYTES:
        raise UnsafeFileError("Tệp quá lớn.")
    if data[:5] != b"%PDF-":
        raise UnsafeFileError("Tệp không phải PDF.")

    pages = _page_count(data)
    doc = ParsedDocument(source_name=source_name, format="pdf", page_count=pages)
    if pages > MAX_PAGES:
        raise UnsafeFileError(f"PDF có {pages} trang, vượt giới hạn {MAX_PAGES} trang.")

    section: Section | None = None
    question: Question | None = None
    # Phần đáp án và lời giải ở cuối tệp: không đưa vào phiếu, chỉ dùng để gợi ý đáp án.
    solution: list[Section] = []
    solution_page = 0
    in_solution = False
    solved: Question | None = None
    page_labels: list = []
    inline: dict[int, Question] = {}
    rects_by_page: dict[int, list] = {}
    page_widths: dict[int, float] = {}
    text_pages = 0
    blank_pages: list[int] = []
    exam = 1  # tệp gộp nhiều đề: đề đang đọc (đếm từ 1) và số ghi trên tiêu đề "ĐỀ n" gần nhất
    exam_number: int | None = None
    # Nhãn "Câu" đứng riêng một dòng, số câu nằm dòng sau: (nhãn, trang, vị trí trên trang)
    pending_label: tuple[str, int, float] | None = None

    try:
        layouts = list(extract_pages(io.BytesIO(data), laparams=LAParams()))
    except Exception as exc:
        raise UnsafeFileError("Không đọc được nội dung PDF.") from exc

    for page_no, layout in enumerate(layouts, start=1):
        height = layout.height
        chars = 0
        rects_by_page[page_no] = _colored_rects(layout)
        page_widths[page_no] = layout.width
        for container in layout:
            if not isinstance(container, LTTextContainer):
                continue
            container_text = _norm(container.get_text())
            chars += len(container_text.strip())

            lines = [container] if isinstance(container, LTTextLine) else [
                obj for obj in container if isinstance(obj, LTTextLine)
            ]
            i = 0
            while i < len(lines):
                line_text = _norm(lines[i].get_text())
                stripped = line_text.strip()
                if not in_solution and (RE_SOLUTION_PART.match(stripped) or (question and re.fullmatch(r"ĐÁP\s+ÁN\s*:?", stripped))):
                    in_solution, solution_page, solved = True, page_no, None
                    i += 1
                    continue
                heading_number = None if RE_QUESTION.match(line_text) else exam_heading_number(stripped)
                if heading_number is not None and heading_number != exam_number:
                    # "ĐỀ n" mới (kể cả ngay sau phần lời giải của đề trước): câu sau đó thuộc đề mới.
                    if any(s.exam == exam and s.questions for s in doc.sections):
                        exam += 1
                    exam_number, in_solution, section, question = heading_number, False, None, None
                    i += 1
                    continue
                if heading_number is not None:
                    i += 1  # tiêu đề lặp ở đầu trang của cùng đề: không phải nội dung câu
                    continue
                if in_solution:
                    if RE_SECTION.match(stripped):
                        solution.append(Section(title=stripped, kind=_section_kind(stripped)))
                        solved = None
                    elif (qm := RE_QUESTION.match(line_text)):
                        if not solution:
                            solution.append(Section(title=UNTITLED_SECTION))
                        number = int(qm.group(1))
                        if number == 1 and solution[-1].questions and solution[-1].questions[-1].number > 1:
                            # cùng quy tắc tách phần như phần đề, để hình dạng hai bên còn so khớp được
                            solution.append(Section(title=UNTITLED_SECTION))
                        solved = Question(number=number, kind=solution[-1].kind)
                        solution[-1].questions.append(solved)
                        rest = line_text[qm.end():]
                        if (chosen := RE_CHOSEN.search(rest) or re.fullmatch(r"\s*([A-D])[.]?\s*", rest)):
                            solved.solution_choice = chosen.group(1)
                    elif solved is not None:
                        short = RE_SHORT_ANSWER_ANYWHERE.search(line_text) if solved.kind in ("short_answer", "unknown") else None
                        if short and short.group(1).strip(" .;,:"):
                            value, flag, message = short_answer_value(short.group(1))
                            if value is not None:
                                solved.answer = Answer("suggested", value, ["solution"], message)
                            if flag:
                                solved.add_flag(flag, message, "info" if flag == "answer_unit_removed" else "error")
                        if (chosen := RE_CHOSEN.search(line_text)) and not solved.solution_choice:
                            solved.solution_choice = chosen.group(1)
                        if (verdict := tf_verdict(line_text)):
                            solved.solution_statements[verdict[0]] = verdict[1]
                    i += 1
                    continue
                if RE_SECTION.match(line_text.strip()):
                    # Tiêu đề phần có thể trải qua vài dòng; dừng khi gặp "Câu n." hoặc phần kế để không nuốt câu hỏi.
                    parts = [line_text]
                    j = i + 1
                    while j < len(lines):
                        nxt = _norm(lines[j].get_text())
                        if RE_QUESTION.match(nxt) or RE_SECTION.match(nxt.strip()):
                            break
                        parts.append(nxt)
                        j += 1
                    title = " ".join(" ".join(parts).split())
                    declared = RE_DECLARED.search(title)
                    if RE_FIRST_PART.match(title) and any(s.exam == exam and s.questions for s in doc.sections):
                        exam += 1  # "PHẦN I" lặp lại khi đề hiện tại đã có câu: tệp gộp nhiều đề thiếu tiêu đề "ĐỀ n"
                    infer_untitled_first_part(doc.sections, exam, title)
                    section = Section(
                        exam=exam,
                        title=title,
                        kind=_section_kind(title),
                        declared_first=int(declared.group(1)) if declared else None,
                        declared_last=int(declared.group(2)) if declared else None,
                    )
                    doc.sections.append(section)
                    question = None
                    i = j
                    continue
                m = RE_QUESTION.match(line_text)
                at_page, at_top = page_no, round(height - lines[i].y1, 1)
                if m is None and pending_label is not None:
                    joined = pending_label[0].strip() + " " + line_text.lstrip()
                    m = RE_QUESTION.match(joined)
                    if m:
                        line_text = joined
                        at_page, at_top = pending_label[1], pending_label[2]
                pending_label = None
                if m is None and re.fullmatch(r"\s*C[âa]u\s*", line_text):
                    pending_label = (line_text, page_no, round(height - lines[i].y1, 1))
                    i += 1
                    continue
                if m:
                    number = int(m.group(1))
                    if section is not None and section.questions and number == 1 and section.questions[-1].number > 1:
                        # Số câu quay về 1 mà không có tiêu đề phần: phần (hoặc đề) mới thiếu tiêu đề, như bộ đọc Word.
                        if sum(1 for s in doc.sections if s.exam == exam) >= 2:
                            exam += 1
                        section = Section(title=UNTITLED_SECTION, exam=exam)
                        section.add_flag(
                            "section_inferred",
                            "Số câu bắt đầu lại từ 1 mà không có tiêu đề phần; đã tách thành phần mới. Cô kiểm lại ranh giới phần.",
                        )
                        doc.sections.append(section)
                    if section is None:
                        section = Section(title=UNTITLED_SECTION, exam=exam)
                        doc.sections.append(section)
                    question = Question(
                        number=number,
                        kind=section.kind,
                        stem=[Block("text", " ".join(line_text[m.end():].split()))],
                        page=at_page,
                        top=at_top,
                    )
                    question.answer = Answer("missing", None, [], "PDF: đáp án chưa đọc tự động.")
                    question.add_flag(
                        "pdf_text_locating_only",
                        "Chữ trích từ PDF chỉ dùng để định vị; hiển thị bằng ảnh trang.",
                        "info",
                    )
                    section.questions.append(question)
                if question is not None:
                    _collect_labels(lines[i], page_no, height, page_labels)
                    if not m:
                        _collect_inline(line_text, question, inline)
                i += 1
        if chars >= MIN_CHARS_FOR_TEXT_PAGE:
            text_pages += 1
        else:
            blank_pages.append(page_no)

    if pages and text_pages == 0:
        doc.add_flag("no_text_layer", SCANNED_PDF_MESSAGE)
    elif len(blank_pages) * 2 > pages:
        # Phần lớn trang là ảnh quét: câu trên các trang đó không được tìm thấy, kết quả đọc được chỉ là một mảnh.
        doc.add_flag(
            "mostly_scanned",
            f"{len(blank_pages)}/{pages} trang là ảnh quét, không có lớp chữ (trang "
            + ", ".join(map(str, blank_pages)) + "); câu trên các trang này không đọc được. " + SCANNED_PDF_ADVICE,
        )
    elif blank_pages:
        doc.add_flag("pages_without_text", "Trang không có chữ (có thể là ảnh): " + ", ".join(map(str, blank_pages)) + ".", "info")
    if not doc.questions and text_pages:
        doc.add_flag("no_questions", "Không tìm thấy câu hỏi nào có dạng \"Câu n.\".")
    seen_labels = _assign_marks(doc, page_labels, rects_by_page, page_widths)
    _infer_kinds(doc, seen_labels)
    marked = _decide_marked(doc, seen_labels)
    marked += _apply_inline(doc, inline)
    filled = _apply_solution_answers(doc, solution, solution_page) if solution else 0
    filled = max(filled, marked)
    if solution:
        doc.add_flag(
            "solution_part_skipped",
            f"Phần đáp án và lời giải từ trang {solution_page} không đưa vào phiếu trả lời"
            + (f"; đã dùng để gợi ý đáp án cho {filled} câu (cô vẫn phải kiểm)." if filled else "."),
            "info",
        )
    if not filled:
        doc.add_flag("answers_not_read", "Đáp án trong PDF chưa được đọc tự động; cô nhập ở màn duyệt.", "info")
    validate(doc)
    return doc


def render_page(data: bytes, page_index: int, scale: float = 2.0) -> bytes:
    """Dựng một trang PDF thành ảnh PNG (page_index tính từ 0)."""
    import pypdfium2 as pdfium

    pdf = pdfium.PdfDocument(data)
    try:
        if not 0 <= page_index < len(pdf):
            raise IndexError("Trang không tồn tại.")
        bitmap = pdf[page_index].render(scale=scale)
        out = io.BytesIO()
        bitmap.to_pil().save(out, format="PNG")
        return out.getvalue()
    finally:
        pdf.close()
