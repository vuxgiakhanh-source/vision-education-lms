"""Test bộ đọc đề (DOCX, PDF). Tệp thử được dựng tại chỗ, không dùng đề thật của cô.

Nguyên tắc cần giữ: không có bằng chứng thì đáp án là "missing"; không chắc thì có Flag mức error;
không bao giờ đọc sai mà không báo.
"""

from __future__ import annotations

import io
import zipfile
from xml.sax.saxutils import escape

import pytest

from app.modules.exams.teacher.imports.readers import (
    UnsafeFileError,
    UnsupportedFormatError,
    read_exam,
)
from app.modules.exams.teacher.imports.readers.docx_reader import read_docx
from app.modules.exams.teacher.imports.readers.model import plain
from app.modules.exams.teacher.imports.schemas import DocxReviewResponse
from app.modules.exams.teacher.papers.schemas import PaperQuestionContent
from app.modules.exams.student.room.schemas import StudentQuestionContent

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


def read(*body: str) -> object:
    return read_docx(make_docx(*body), "thu.docx")


def only_question(doc):
    assert len(doc.questions) == 1
    return doc.questions[0]


# ----- đáp án trắc nghiệm -----
def test_marked_option_is_suggested_from_highlight():
    q = only_question(read(p(run("Câu 1. Chọn đúng.")), opts(b="H")))
    assert q.kind == "multiple_choice"
    assert list(q.options) == ["A", "B", "C", "D"]
    assert q.answer.status == "suggested"
    assert q.answer.value == "B"
    assert q.answer.sources == ["highlight"]


def test_underline_also_counts_as_mark():
    q = only_question(read(p(run("Câu 1. x")), opts(c="U")))
    assert q.answer.value == "C"


def test_no_mark_is_missing_never_a_default():
    q = only_question(read(p(run("Câu 1. x")), opts()))
    assert q.answer.status == "missing"
    assert q.answer.value is None
    assert q.needs_review


@pytest.mark.parametrize(("first", "others", "expected"), [
    ("0000CC", "0000FF", None), ("", "0000FF", None), ("000000", "0000FF", None),
    ("invalid", "0000FF", None), ("FF0000", "0000FF", "A"), ("FF0000", "", "A"),
])
def test_label_color_requires_an_explicit_distinct_mark(first, others, expected):
    def option(label, color):
        if not color:
            return run(f"{label}. x ")
        return f'<w:r><w:rPr><w:color w:val="{color}"/></w:rPr><w:t>{label}. x </w:t></w:r>'

    q = only_question(read(p(run("Câu 1. Chọn đúng.")),
                           p(option("A", first), *(option(label, others) for label in "BCD"))))
    assert q.answer.value == expected
    if expected is None:
        assert q.answer.status == "missing" and q.needs_review
        assert any(f.code == "ambiguous_label_color" for f in q.flags)


def test_two_marked_options_is_conflict_with_no_value():
    q = only_question(read(p(run("Câu 1. x")), opts(a="H", c="H")))
    assert q.answer.status == "conflict"
    assert q.answer.value is None
    assert any(f.code == "multiple_marked" for f in q.flags)


def test_highlighted_whitespace_alone_is_not_a_mark():
    row = p(tab(), run("A. "), run("một"), run(" ", "H"), tab(), run("B. "), run("hai"),
            tab(), run("C. "), run("ba"), tab(), run("D. "), run("bốn"))
    q = only_question(read(p(run("Câu 1. x")), row))
    assert q.answer.status == "missing"


def test_mark_on_label_only_counts_for_that_option():
    row = p(tab(), run("A. "), run("một"), tab(), run("B. ", "H"), run("hai"),
            tab(), run("C. "), run("ba"), tab(), run("D. "), run("bốn"))
    q = only_question(read(p(run("Câu 1. x")), row))
    assert q.answer.value == "B"


def test_options_split_over_two_lines_are_read():
    two = [
        p(tab(), run("A. "), run("một"), tab(), run("B. "), run("hai", "H")),
        p(tab(), run("C. "), run("ba"), tab(), run("D. "), run("bốn")),
    ]
    q = only_question(read(p(run("Câu 1. x")), *two))
    assert list(q.options) == ["A", "B", "C", "D"]
    assert q.answer.value == "B"


def test_options_each_on_own_line_are_read():
    lines = [p(tab(), run(f"{label}. "), run(text, "H" if label == "D" else "")) for label, text in zip("ABCD", ["a", "b", "c", "d"])]
    q = only_question(read(p(run("Câu 1. x")), *lines))
    assert list(q.options) == ["A", "B", "C", "D"]
    assert q.answer.value == "D"


# ----- khối Lời giải nằm giữa đề và phương án -----
def test_solution_between_stem_and_options_keeps_options():
    doc = read(
        p(run("Câu 1. x")),
        p(run("Lời giải", bold=True)),
        p(run("Chọn B", "H")),
        p(run("Ta có kết quả.")),
        opts(b="H"),
    )
    q = only_question(doc)
    assert list(q.options) == ["A", "B", "C", "D"]
    assert q.solution_choice == "B"
    assert q.answer.status == "suggested"
    assert q.answer.sources == ["highlight", "solution"]
    assert "Ta có kết quả" in q.solution_text
    assert "Ta có kết quả" not in plain(q.stem)


def test_solution_disagreeing_with_mark_is_conflict_not_silent():
    doc = read(p(run("Câu 1. x")), p(run("Lời giải")), p(run("Chọn A")), opts(b="H"))
    q = only_question(doc)
    assert q.answer.status == "conflict"
    assert q.answer.value == "B"  # giữ dấu đánh dấu để cô thấy, nhưng không được coi là chắc
    assert any(f.code == "answer_sources_disagree" for f in q.flags)
    assert q.needs_review


def test_solution_only_answer_is_single_source():
    doc = read(p(run("Câu 1. x")), p(run("Lời giải")), p(run("Chọn C")), opts())
    q = only_question(doc)
    assert q.answer.status == "suggested"
    assert q.answer.value == "C"
    assert q.answer.sources == ["solution"]


def test_second_option_group_inside_solution_is_flagged():
    doc = read(p(run("Câu 1. x")), opts(a="H"), p(run("Lời giải")), opts())
    q = only_question(doc)
    assert any(f.code == "options_restart" for f in q.flags)


# ----- không nhầm nhãn trong đề với phương án -----
def test_label_inside_stem_sentence_is_not_an_option():
    doc = read(
        p(run("Câu 1. Cho điểm C. Có bao nhiêu điểm D thỏa mãn?")),
        p(run("C. là điểm đặc biệt của đoạn thẳng.")),
        opts(a="H"),
    )
    q = only_question(doc)
    assert list(q.options) == ["A", "B", "C", "D"]
    assert q.options["C"] and plain(q.options["C"]) == "ba"
    assert "điểm đặc biệt" in plain(q.stem)


def test_options_must_follow_in_order():
    row = p(tab(), run("B. "), run("hai"), tab(), run("A. "), run("một"))
    q = only_question(read(p(run("Câu 1. x")), row))
    assert q.options == {}
    assert any(f.code == "options_missing" for f in q.flags) or q.kind == "unknown"


def test_incomplete_options_are_flagged():
    row = p(tab(), run("A. "), run("một"), tab(), run("B. "), run("hai"))
    doc = read(
        p(run("PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.")),
        p(run("Câu 1. x")),
        row,
    )
    q = only_question(doc)
    assert any(f.code == "options_incomplete" for f in q.flags)


# ----- đúng/sai -----
TF_SECTION = "PHẦN II. Câu trắc nghiệm đúng sai. Thí sinh trả lời từ câu 1 đến câu 1."


def tf_line(marks: str) -> str:
    """marks: 4 ký tự, mỗi ký tự là mark của ý a,b,c,d ('-' là không đánh dấu)."""
    parts = []
    for label, mark in zip("abcd", marks):
        parts += [tab(), run(f"{label}) "), run("nội dung", "" if mark == "-" else mark)]
    return p(*parts)


def test_true_false_on_one_line_reads_all_four():
    doc = read(p(run(TF_SECTION)), p(run("Câu 1. Khi đó:")), tf_line("HH-H"))
    q = only_question(doc)
    assert q.kind == "true_false"
    assert list(q.options) == ["a", "b", "c", "d"]
    assert q.answer.status == "suggested"
    assert q.answer.value == {"a": True, "b": True, "c": False, "d": True}
    assert any(f.code == "convention_assumed" for f in q.flags)


def test_true_false_without_marks_is_missing_not_all_false():
    doc = read(p(run(TF_SECTION)), p(run("Câu 1. Khi đó:")), tf_line("----"))
    q = only_question(doc)
    assert q.answer.status == "missing"
    assert q.answer.value is None


def test_true_false_with_too_few_statements_is_error_in_explicit_section():
    row = p(tab(), run("a) "), run("x", "H"), tab(), run("b) "), run("y"))
    doc = read(p(run(TF_SECTION)), p(run("Câu 1. Khi đó:")), row)
    q = only_question(doc)
    flag = next(f for f in q.flags if f.code == "statements_incomplete")
    assert flag.severity == "error"


def test_true_false_with_two_statements_without_section_is_info_only():
    row = p(tab(), run("a) "), run("x"), tab(), run("b) "), run("y"))
    doc = read(p(run("Câu 1. Khi đó:")), row)
    q = only_question(doc)
    assert q.kind == "true_false"
    flag = next(f for f in q.flags if f.code == "statements_incomplete")
    assert flag.severity == "info"


# ----- trả lời ngắn -----
def test_docx_lms_tags_read_across_runs_without_changing_question_content():
    document = read_docx(make_docx(
        p(run("PHẦN III. Trả lời ngắn")),
        p(run("Câu 1. [[LMS:f-123"), run("|-|2]] Tính 1 + 1.")),
        p(run("Câu 2. [[LMS:mã sai]] Tính 2 + 2.")),
        p(run("Câu 3. Tính 3 + 3.")),
    ))
    tagged, malformed, untagged = document.questions
    assert tagged.import_tags == {"knowledge": "f-123", "type": "-", "level": "2"}
    assert "".join(block.text for block in tagged.stem) == "Tính 1 + 1."
    assert malformed.import_tags is None
    assert any(flag.code == "invalid_import_tag" for flag in malformed.flags)
    assert "".join(block.text for block in malformed.stem) == "Tính 2 + 2."
    assert untagged.import_tags is None


def test_short_answer_without_key_is_missing():
    doc = read(p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn. Thí sinh trả lời từ câu 1 đến câu 1.")), p(run("Câu 1. Tính.")))
    q = only_question(doc)
    assert q.kind == "short_answer"
    assert q.answer.status == "missing"


def test_short_answer_with_key_line_is_suggested():
    doc = read(
        p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn. Thí sinh trả lời từ câu 1 đến câu 1.")),
        p(run("Câu 1. Tính.")),
        p(run("Đáp số: 3,5")),
    )
    q = only_question(doc)
    assert q.answer.status == "suggested"
    assert q.answer.value == "3,5"


def test_question_without_any_structure_is_unknown_and_flagged():
    q = only_question(read(p(run("Câu 1. Chứng minh rằng ..."))))
    assert q.kind == "unknown"
    assert any(f.code == "kind_unknown" for f in q.flags)
    assert q.answer.status == "missing"


# ----- số câu, đánh số -----
def make_section(n_declared: int, n_found: int) -> list[str]:
    body = [p(run(f"PHẦN III. Câu trắc nghiệm trả lời ngắn. Thí sinh trả lời từ câu 1 đến câu {n_declared}."))]
    body += [p(run(f"Câu {i}. Tính.")) for i in range(1, n_found + 1)]
    return body


def test_count_matches_declared_has_no_section_flag():
    doc = read(*make_section(3, 3))
    assert doc.sections[0].flags == []
    assert "section_problems" not in [f.code for f in doc.flags]


def test_missing_questions_are_reported_with_numbers():
    doc = read(*make_section(6, 4))
    flag = next(f for f in doc.sections[0].flags if f.code == "count_mismatch")
    assert "Thiếu: 5, 6" in flag.message
    assert any(f.code == "section_problems" for f in doc.flags)


def test_extra_questions_beyond_declared_are_reported():
    doc = read(*make_section(2, 3))
    flag = next(f for f in doc.sections[0].flags if f.code == "count_mismatch")
    assert "Ngoài khoảng" in flag.message


def test_numbering_restart_without_heading_starts_a_new_flagged_section():
    """Số câu quay về 1 mà không có tiêu đề phần: tách phần mới và bắt cô kiểm (ca thật: Đề 2 tệp ĐỀ 1-2 thiếu PHẦN I)."""
    doc = read(p(run("Câu 1. a")), p(run("Câu 2. b")), p(run("Câu 1. c")))
    assert [[q.number for q in s.questions] for s in doc.sections] == [[1, 2], [1]]
    assert any(f.code == "section_inferred" and f.severity == "error" for f in doc.sections[1].flags)


def test_duplicate_question_number_is_flagged():
    doc = read(p(run("Câu 1. a")), p(run("Câu 2. b")), p(run("Câu 2. c")))
    flagged = [q.number for q in doc.questions if any(f.code == "duplicate_number" for f in q.flags)]
    assert flagged == [2]


def test_numbering_gap_is_info():
    doc = read(p(run("Câu 1. a")), p(run("Câu 3. b")))
    gap = next(f for f in doc.questions[1].flags if f.code == "number_gap")
    assert gap.severity == "info"


def test_document_without_questions_is_flagged():
    doc = read(p(run("Chỉ có một dòng chữ bất kỳ.")))
    assert any(f.code == "no_questions" and f.severity == "error" for f in doc.flags)


# ----- nội dung đặc biệt -----
def test_table_inside_question_preserves_rows_and_images_through_review_and_room():
    figures = (
        '<w:tbl><w:tr><w:tc>' + p('<w:r><w:drawing><a:blip r:embed="rId2"/></w:drawing></w:r>')
        + '</w:tc></w:tr><w:tr><w:tc>' + p(run("Hình 1")) + '</w:tc></w:tr></w:tbl>'
    )
    doc = read(p(run("Câu 1. Cho bảng sau.")), figures, opts(a="H"))
    q = only_question(doc)
    assert q.stem[-1].kind == "table"
    assert doc.assets == ["word/media/image2.png"]
    review_question = DocxReviewResponse.model_validate(doc.to_dict()).sections[0].questions[0]
    persisted = PaperQuestionContent.model_validate(review_question.model_dump()).model_dump()
    rows = StudentQuestionContent.model_validate(persisted).stem[-1].rows
    assert rows[0][0][0].ref == "word/media/image2.png"
    assert rows[1][0][0].text == "Hình 1"


def test_merged_table_inside_question_is_flagged():
    merged = table().replace("<w:tc>", '<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>')
    q = only_question(read(p(run("Câu 1. Cho bảng sau.")), merged, opts(a="H")))
    assert any(f.code == "table_skipped" and f.severity == "error" for f in q.flags)


def test_table_inside_solution_is_not_flagged_on_question():
    """Đề thật Đ1 câu 3: bảng nằm trong "Lời giải" không hiện cho học sinh, không cần cảnh báo ở câu."""
    doc = read(p(run("Câu 1. Tính.")), opts(a="H"), p(run("Lời giải")), table())
    q = only_question(doc)
    assert not any(f.code == "table_skipped" for f in q.flags)
    assert any(f.code == "tables_skipped" for f in doc.flags)


def test_items_before_first_question_of_section_are_flagged():
    """Đề thật mã 101: câu đúng/sai đầu tiên thiếu "Câu 1." nên các ý a)–d) không thuộc câu nào."""
    doc = read(
        p(run("PHẦN II. Đúng sai. Thí sinh trả lời từ câu 1 đến câu 2.")),
        p(run("Bảng sau mô tả kết quả điều tra.")), p(run("a) Ý thứ nhất.")), p(run("b) Ý thứ hai.")),
        p(run("Câu 1. Một cơ sở sản xuất.")), p(run("a) Ý một.")), p(run("b) Ý hai.")),
    )
    flags = [f for f in doc.sections[0].flags if f.code == "unlabeled_question"]
    assert len(flags) == 1 and flags[0].severity == "error"
    assert "a) Ý thứ nhất." in flags[0].message


def test_part_title_with_letter_is_not_an_unlabeled_question():
    doc = read(p(run("PHẦN I. Trắc nghiệm")), p(run("A. TRẮC NGHIỆM KHÁCH QUAN")), p(run("Câu 1. x")), opts(a="H"))
    assert not any(f.code == "unlabeled_question" for f in doc.sections[0].flags)


def test_cover_code_and_range_in_paragraph_after_heading():
    cover = table().replace(">x<", ">Mã đề 0102<")
    doc = read(cover, p(run("PHẦN I. Trắc nghiệm")), p(run("Học sinh trả lời từ câu 1 đến câu 3.")),
               p(run("Câu 1. Tính.")), opts(a="H"), p(run("Câu 3. Tính tiếp.")), opts(b="H"))
    section = doc.sections[0]
    assert doc.exam_code == "0102"
    assert not any(f.code == "tables_skipped" for f in doc.flags)
    assert [q.number for q in section.questions] == [1, 3]
    assert (section.declared_first, section.declared_last) == (1, 3)
    assert any(f.code == "count_mismatch" and "Thiếu: 2." in f.message for f in section.flags)


def test_true_false_solution_conclusions_can_span_paragraphs_without_replacing_options():
    doc = read(
        p(run("PHẦN II. Trắc nghiệm đúng sai")), p(run("Câu 1. Xét các mệnh đề.")),
        p(run("a) Mệnh đề thứ nhất.")), p(run("b) Mệnh đề thứ hai.")),
        p(run("c) Mệnh đề thứ ba.")), p(run("d) Mệnh đề thứ tư.")),
        p(run("Hướng dẫn giải")), p(run("a) Sai số của phép đo là 2.")), p(run("Suy ra mệnh đề Đúng.")),
        p(run("b) S = 5.")), p(run("Suy ra mệnh đề Sai.")),
        p(run("Đáp án: c) Đúng, d) Sai.")),
    )
    q = only_question(doc)
    assert list(q.options) == ["a", "b", "c", "d"]
    assert q.answer.value == {"a": True, "b": False, "c": True, "d": False}
    assert not any(f.code == "options_restart" for f in q.flags)


def test_conflicting_verdicts_in_solution_are_not_suggested():
    q = only_question(read(
        p(run("PHẦN II. Trắc nghiệm đúng sai")), p(run("Câu 1. Xét các mệnh đề.")),
        p(run("a) Thứ nhất. b) Thứ hai. c) Thứ ba. d) Thứ tư.")),
        p(run("Lời giải: a) Đúng, b) Sai, c) Đúng, d) Sai.")),
        p(run("a) Xét giá trị trên. Suy ra mệnh đề Sai.")),
    ))
    assert q.answer.status == "conflict" and q.answer.value is None
    assert any(f.code == "solution_statements_disagree" for f in q.flags)


@pytest.mark.parametrize("has_key", [True, False])
def test_repeat_of_first_statement_at_fourth_position_is_recovered_only_with_key(has_key):
    solution = [p(run("Lời giải: a) Sai, b) Sai, c) Đúng, d) Đúng."))] if has_key else []
    q = only_question(read(
        p(run("PHẦN II. Trắc nghiệm đúng sai")), p(run("Câu 1. Xét các mệnh đề.")),
        p(run("a) Thứ nhất. b) Thứ hai. c) Thứ ba.")), p(run("a) Thứ tư.")), *solution,
    ))
    if has_key:
        assert plain(q.options["d"]) == "Thứ tư."
        assert q.answer.value == {"a": False, "b": False, "c": True, "d": True}
        assert any(f.code == "statement_label_inferred" for f in q.flags)
    else:
        assert list(q.options) == ["a", "b", "c"]
        assert "a) Thứ tư." in plain(q.stem)
        assert q.answer.status == "missing"


def test_short_answer_solution_accepts_explicit_value_without_colon():
    q = only_question(read(
        p(run("PHẦN III. Trả lời ngắn")), p(run("Câu 1. Tính.")),
        p(run("Trả lời: ....")), p(run("Giải")), p(run("Đáp số 4")),
    ))
    assert q.answer.value == "4"


@pytest.mark.parametrize("number", ["16", "2037", "75,6"])
def test_short_answer_mistyped_label_only_in_solution(number):
    head = [p(run("PHẦN III. Trả lời ngắn")), p(run("Câu 1. Tính."))]
    line = p(run("Đán "), run("án:"), run(number))
    assert only_question(read(*head, line)).answer.status == "missing"
    q = only_question(read(*head, p(run("Lời giải")), line))
    assert q.answer.status == "suggested" and q.answer.value == number
    assert number not in plain(q.stem)


def test_contradictory_short_answers_are_never_overwritten():
    head = [p(run("PHẦN III. Trả lời ngắn")), p(run("Câu 1. Tính.")),
            p(run("Lời giải")), p(run("Đáp số: 3,5")), p(run("Đán án: 3.50"))]
    assert only_question(read(*head)).answer.status == "suggested"
    q = only_question(read(*head, p(run("Đáp án: 4")), p(run("Đáp số: 4"))))
    assert q.answer.status == "conflict" and q.answer.value is None
    assert any(f.code == "answer_sources_disagree" for f in q.flags)


@pytest.mark.parametrize("answer", ["4 hoặc 7", "5 x 2", "4 cm hoặc 7 cm", "3 nhân 2"])
def test_short_answer_solution_leaves_alternatives_and_expressions_for_teacher(answer):
    q = only_question(read(
        p(run("PHẦN III. Trả lời ngắn")), p(run("Câu 1. Tính.")),
        p(run("Lời giải")), p(run(f"Đáp số {answer}")),
    ))
    assert q.answer.status == "missing" and q.answer.value is None
    assert any(f.code == "answer_not_numeric" and f.severity == "error" for f in q.flags)


def test_simple_native_word_formula_preserves_delimiters_and_flags_unreadable_math():
    supported = '<m:oMath><m:r><m:t>y=f</m:t></m:r><m:d><m:e><m:r><m:t>x</m:t></m:r></m:e></m:d></m:oMath>'
    unsupported = '<m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num></m:f></m:oMath>'
    q = only_question(read(p(run("Câu 1. Cho "), supported, run(" và "), unsupported), opts(a="H")))
    assert [b.latex for b in q.stem if b.kind == "formula"] == ["y=f(x)", ""]
    assert any(f.code == "omml_partial" for f in q.flags)


def test_wmf_formula_needs_conversion_and_png_does_not():
    doc = read(p(run("Câu 1. Tính "), eq(rid="rId1"), run(" và "), eq(rid="rId2")), opts(a="H"))
    q = only_question(doc)
    formulas = [b for b in q.stem if b.kind == "formula"]
    assert [b.ref for b in formulas] == ["word/media/image1.wmf", "word/media/image2.png"]
    assert [b.needs_conversion for b in formulas] == [True, False]
    assert any(f.code == "formula_needs_conversion" for f in doc.flags)
    assert "word/media/image1.wmf" in doc.assets


def test_formula_in_option_keeps_mark_and_block():
    row = p(tab(), run("A. "), eq(), tab(), run("B. "), eq("H"), tab(), run("C. "), run("ba"), tab(), run("D. "), run("bốn"))
    q = only_question(read(p(run("Câu 1. x")), row))
    assert q.answer.value == "B"
    assert [b.kind for b in q.options["B"]] == ["formula"]


def test_tracked_deletion_is_ignored_and_insertion_is_kept():
    body = p(run("Câu 1. Giữ "), '<w:del><w:r><w:delText>XÓA</w:delText></w:r></w:del>', "<w:ins>" + run("THÊM") + "</w:ins>")
    q = only_question(read(body))
    assert "XÓA" not in plain(q.stem)
    assert "THÊM" in plain(q.stem)


def test_question_label_variants():
    doc = read(p(run("Câu 1: a")), p(run("Câu 2) b")), p(run("Cau 3. c")))
    assert [q.number for q in doc.questions] == [1, 2, 3]


# ----- an toàn tệp -----
def test_doctype_in_document_is_rejected():
    xml = f'<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><w:document {NS}><w:body/></w:document>'
    with pytest.raises(UnsafeFileError):
        read_docx(make_docx(document_xml=xml))


def test_not_a_zip_is_rejected():
    with pytest.raises(UnsafeFileError):
        read_docx(b"PK\x03\x04 broken")


def test_zip_bomb_by_compression_ratio_is_rejected():
    big = f'<?xml version="1.0"?><w:document {NS}><w:body>{"<w:p/>" * 4_000_000}</w:body></w:document>'
    with pytest.raises(UnsafeFileError):
        read_docx(make_docx(document_xml=big))


def test_missing_main_part_is_rejected():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("hello.txt", "x")
    with pytest.raises(UnsafeFileError):
        read_docx(buf.getvalue())


# ----- nhận dạng định dạng theo nội dung -----
def test_format_is_detected_by_content_not_name():
    data = make_docx(p(run("Câu 1. x")), opts(a="H"))
    assert read_exam(data, "doi-duoi.pdf").format == "docx"


def test_legacy_doc_and_unknown_are_reported_as_unsupported():
    with pytest.raises(UnsupportedFormatError):
        read_exam(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 100)
    with pytest.raises(UnsupportedFormatError):
        read_exam(b"MZ\x90\x00 executable")


def test_xlsx_is_reported_as_unsupported_for_now():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("xl/workbook.xml", "<workbook/>")
    with pytest.raises(UnsupportedFormatError):
        read_exam(buf.getvalue())


# ----- PDF -----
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


def test_pdf_locates_questions_pages_and_positions():
    pdf = make_pdf([
        ["PHAN I. Trac nghiem", "Cau 1. Mot cau hoi", "Cau 2. Cau tiep theo"],
        ["Cau 3. Sang trang hai"],
    ])
    doc = read_exam(pdf, "de.pdf")
    assert doc.format == "pdf"
    assert doc.page_count == 2
    assert [(q.number, q.page) for q in doc.questions] == [(1, 1), (2, 1), (3, 2)]
    assert all(q.top is not None for q in doc.questions)
    assert doc.questions[0].top < doc.questions[1].top
    # PDF chưa đọc đáp án: phải là missing, không được đoán
    assert all(q.answer.status == "missing" for q in doc.questions)


def test_pdf_section_header_does_not_swallow_the_next_question():
    doc = read_exam(make_pdf([["PHAN II. Cau hoi", "Cau 1. Noi dung", "Cau 2. Noi dung"]]), "de.pdf")
    assert [q.number for q in doc.questions] == [1, 2]


def test_pdf_question_label_split_over_two_lines_is_joined():
    doc = read_exam(make_pdf([["Cau 1. Mot", "Cau", "2. Nhan bi ngat dong", "Cau 3. Cuoi"]]), "de.pdf")
    assert [q.number for q in doc.questions] == [1, 2, 3]


def test_pdf_standalone_question_numbers_without_punctuation():
    doc = read_exam(make_pdf([["PHAN I. Tu cau 1 den cau 2", "Cau  1 ", "Noi dung",
                               "Cau 2", "Xem lai cau 1", "Cau 3 trong vi du"]]), "de.pdf")
    assert [q.number for q in doc.questions] == [1, 2]


def test_pdf_without_text_is_flagged_as_scan():
    doc = read_exam(make_pdf([[""], [""]]), "quet.pdf")
    assert any(f.code == "no_text_layer" and f.severity == "error" for f in doc.flags)
    assert doc.questions == []


def test_pdf_numbering_problems_are_flagged():
    doc = read_exam(make_pdf([["Cau 1. a", "Cau 3. b", "Cau 3. c"]]), "de.pdf")
    codes = {f.code for q in doc.questions for f in q.flags}
    assert "duplicate_number" in codes


def test_pdf_truncated_file_is_rejected():
    with pytest.raises(UnsafeFileError):
        read_exam(b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n")


def test_render_page_returns_png():
    from app.modules.exams.teacher.imports.readers.pdf_reader import render_page

    png = render_page(make_pdf([["Cau 1. Mot"]]), 0, scale=1.0)
    assert png[:8] == b"\x89PNG\r\n\x1a\n"
    with pytest.raises(IndexError):
        render_page(make_pdf([["Cau 1. Mot"]]), 5)


# ----- ca hồi quy từ đề thật của cô (26/11/2026), dựng lại bằng tệp tổng hợp -----
NUMBERING = (
    '<?xml version="1.0" encoding="UTF-8"?>'
    '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
    '<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/>'
    '<w:lvlText w:val="Câu %1:"/></w:lvl></w:abstractNum>'
    '<w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/>'
    '<w:lvlText w:val="%1."/></w:lvl></w:abstractNum>'
    '<w:num w:numId="7"><w:abstractNumId w:val="1"/></w:num>'
    '<w:num w:numId="8"><w:abstractNumId w:val="2"/></w:num>'
    "</w:numbering>"
)


def numbered(num_id: int, *runs: str) -> str:
    return f'<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="{num_id}"/></w:numPr></w:pPr>{"".join(runs)}</w:p>'


def test_word_auto_numbered_questions_and_options_are_read():
    """R1 (Đề 3 tệp ĐỀ 3-4-5): "Câu %1:" do Word tự đánh số, không có trong văn bản; trước đây mất cả 21 câu."""
    data = make_docx(
        p(run("PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.")),
        numbered(7, run("Cho hàm số y = x. Điểm cực tiểu là")),
        numbered(8, run("1")), numbered(8, run("2", "HU")), numbered(8, run("3")), numbered(8, run("4")),
        numbered(7, run("Tiệm cận ngang của đồ thị là")),
        p(run("A. 1"), tab(), run("B. 2"), tab(), run("C. 3"), tab(), run("D. 4")),
        extra_files={"word/numbering.xml": NUMBERING.encode("utf-8")},
    )
    doc = read_docx(data)
    assert [q.number for q in doc.questions] == [1, 2]
    first = doc.questions[0]
    assert list(first.options) == ["A", "B", "C", "D"] and first.answer.value == "B"
    assert any(f.code == "auto_numbering_used" for f in doc.flags)


@pytest.mark.parametrize(
    "title, kind",
    [
        ("Phần III. Câu hỏi trắc nghiệm điền đáp án. Thí sinh làm từ câu 1 đến câu 6.", "short_answer"),
        ("PHẦN II. Thí sinh trả lời từ câu 1 đến câu 4. Trong mỗi ý (a), (b), (c), (d) ở mỗi câu, chọn đúng hoặc sai.", "true_false"),
        ("PHẦN III. (3,0 điểm) Trắc nghiệm lựa chọn câu trả lời ngắn.", "short_answer"),
        ("PHẦN II. Câu trắc nghiệm đúng sai.", "true_false"),
        ("PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.", "multiple_choice"),
        ("PHẦN II-TỰ LUẬN", "unknown"),
    ],
)
def test_section_kind_from_real_headings(title, kind):
    """R3, R6: tiêu đề có chữ "trắc nghiệm" ở cả ba loại phần; trước đây "điền đáp án" bị xếp trắc nghiệm."""
    from app.modules.exams.teacher.imports.readers.headings import section_kind

    assert section_kind(title) == kind


def test_missing_part_heading_after_short_answers_keeps_options():
    """R2 (Đề 2 tệp ĐỀ 1-2): sau Phần III của đề 1, đề 2 vào thẳng "Câu 1" trắc nghiệm không có tiêu đề phần.
    Trước đây 15 câu bị gộp vào phần trả lời ngắn và mất cả phương án."""
    doc = read_docx(make_docx(
        p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn.")),
        p(run("Câu 1. Tính a.")), p(run("Câu 2. Tính b.")),
        p(run("Câu 1: Cho hàm số. Khẳng định nào đúng?")),
        p(run("A. x"), tab(), run("B. y")), p(run("C. z"), tab(), run("D", "HU"), run(". w", "H")),
    ))
    second = doc.sections[1].questions[0]
    assert (second.kind, list(second.options), second.answer.value) == ("multiple_choice", ["A", "B", "C", "D"], "D")


def test_exam_heading_starts_a_new_exam():
    doc = read_docx(make_docx(
        p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn.")), p(run("Câu 1. a")), p(run("Câu 2. b")),
        p(run("ĐỀ 8-ÔN THI GIỮA KÌ I")), p(run("Câu 1. c")), p(run("A. 1"), tab(), run("B. 2")),
    ))
    assert len(doc.sections) == 2 and doc.sections[1].questions[0].kind == "multiple_choice"


@pytest.mark.parametrize(
    "line, value, flag",
    [
        ("Đáp số: 9.", "9", None),                 # R4: trước đây gợi ý "9." mà bộ chấm coi khác "9"
        ("Đáp án: 1,6m", "1,6", "answer_unit_removed"),
        ("Đáp án: 11,6", "11,6", None),
        ("Đáp án: hai mươi", None, "answer_not_numeric"),
        ("Đáp án: -0,25 ;", "-0,25", None),
    ],
)
def test_short_answer_suggestions_are_numbers_the_grader_accepts(line, value, flag):
    doc = read_docx(make_docx(p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn.")), p(run("Câu 1. Tính.")), p(run(line))))
    q = doc.questions[0]
    assert q.answer.value == value
    assert (flag in {f.code for f in q.flags}) if flag else not any(f.code.startswith("answer_") for f in q.flags)
    if value is not None:
        from app.modules.exams.domain.grading import normalize_short

        assert normalize_short(value) == normalize_short(value.replace(",", "."))


def test_short_answer_in_an_unreadable_formula_is_left_for_the_teacher():
    """R4 (Câu 2 phần III tệp DA ĐỀ 1-2): "Đáp án: [công thức] ." trước đây gợi ý "."."""
    doc = read_docx(make_docx(p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn.")), p(run("Câu 1. Tính.")), p(run("Đáp án: "), eq(), run(" ."))))
    q = doc.questions[0]
    assert q.answer.status == "missing" and any(f.code == "answer_is_formula" for f in q.flags)


def test_true_false_verdicts_written_in_the_solution_are_suggested():
    """R5 (tệp DA ĐỀ 1-2): đáp án đúng/sai ghi bằng chữ trong Lời giải, không tô màu."""
    doc = read_docx(make_docx(
        p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Cho hàm số.")),
        p(run("a) x")), p(run("b) y")), p(run("c) z")), p(run("d) w")),
        p(run("Lời giải")), p(run("a) Sai :")), p(run("b) Đúng")), p(run("c) Sai")), p(run("d) Đúng.")),
    ))
    q = doc.questions[0]
    assert q.answer.status == "suggested" and q.answer.value == {"a": False, "b": True, "c": False, "d": True}
    assert not any(f.code == "options_restart" for f in q.flags)


def test_true_false_highlight_that_contradicts_the_solution_is_a_conflict():
    doc = read_docx(make_docx(
        p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Cho hàm số.")),
        p(run("a) x", "H")), p(run("b) y")), p(run("c) z")), p(run("d) w")),
        p(run("Lời giải")), p(run("a) Sai")), p(run("b) Sai")), p(run("c) Sai")), p(run("d) Sai")),
    ))
    assert doc.questions[0].answer.status == "conflict"


@pytest.mark.parametrize(
    "raw, value, flag",
    [
        ("8, 64 .", "8,64", None),   # PDF Lê Thánh Tông: pdfminer tách "8,64" thành "8, 64"; trước đây ra 8
        ("0, 6 .", "0,6", None),
        ("3 ,5", "3,5", None),
        ("12 cm", "12", "answer_unit_removed"),
        ("12 cm²", "12", "answer_unit_removed"),
        ("42,5 tấn", "42,5", "answer_unit_removed"),
        ("50%", "50", "answer_unit_removed"),
        ("4 hoặc 7", None, "answer_not_numeric"),
        ("25000000 .", "25000000", None),
        ("abc", None, "answer_not_numeric"),
    ],
)
def test_short_answer_value_normalization(raw, value, flag):
    from app.modules.exams.teacher.imports.readers.answer_text import short_answer_value

    assert short_answer_value(raw)[:2] == (value, flag)


def test_mid_line_short_answer_in_pdf_solution_is_found():
    """PDF Đô Lương: "... = . Đáp số: 67." nằm cuối dòng tính toán, không ở đầu dòng."""
    from app.modules.exams.teacher.imports.readers.answer_text import RE_SHORT_ANSWER_ANYWHERE

    assert RE_SHORT_ANSWER_ANYWHERE.search("2CO giảm được lớn nhất là 42,5 tấn. Đáp số: 42,5. ").group(1).strip() == "42,5."


# ----- PDF: nhận dấu tô màu và gạch chân của cô (hàm gán vị trí, dữ liệu tổng hợp) -----
def _pdf_doc_with_questions(*kinds):
    from app.modules.exams.teacher.imports.readers.model import ParsedDocument, Question, Section

    doc = ParsedDocument(source_name="x.pdf", format="pdf")
    section = Section(title="PHẦN", kind=kinds[0])
    for i, kind in enumerate(kinds, start=1):
        section.questions.append(Question(number=i, kind=kind, page=1, top=100.0 * i))
    doc.sections.append(section)
    return doc


def _row(labels_x, top, page_height=800.0):
    y0 = page_height - top - 20
    return [(lab, 1, top + 8, x, x + 8, y0, y0 + 12) for lab, x in labels_x]


def test_pdf_highlight_on_option_content_marks_that_option():
    """Mã đề 101: cô tô phần nội dung phương án (vùng màu nằm bên phải nhãn), không tô chữ cái nhãn."""
    from app.modules.exams.teacher.imports.readers.pdf_reader import _assign_marks, _decide_marked

    doc = _pdf_doc_with_questions("multiple_choice")
    labels = _row([("A", 70), ("B", 200), ("C", 330), ("D", 460)], top=110)
    y0 = labels[0][5]
    rects = {1: [(215, y0 - 3, 245, y0 + 14)]}  # tô sau nhãn B
    seen = _assign_marks(doc, labels, rects, {1: 600})
    assert _decide_marked(doc, seen) == 1 and doc.questions[0].answer.value == "B"


def test_pdf_colored_underline_below_the_label_marks_that_option():
    """Đề 1-2: nhãn đáp án được gạch chân màu xanh (hình chữ nhật cao ~2pt ngay dưới chữ)."""
    from app.modules.exams.teacher.imports.readers.pdf_reader import _assign_marks, _decide_marked

    doc = _pdf_doc_with_questions("multiple_choice")
    labels = _row([("A", 70), ("B", 200), ("C", 330), ("D", 460)], top=110)
    y0 = labels[0][5]
    rects = {1: [(460, y0 - 2, 468, y0 - 0.5)]}
    _decide_marked(doc, _assign_marks(doc, labels, rects, {1: 600}))
    assert doc.questions[0].answer.value == "D"


def test_pdf_true_false_from_highlight_requires_teacher_review():
    """Mã đề 101 câu 2: dấu trên ảnh công thức không hiện ra trên PDF, nên "không tô" chưa chắc là Sai."""
    from app.modules.exams.teacher.imports.readers.pdf_reader import _assign_marks, _decide_marked

    doc = _pdf_doc_with_questions("true_false")
    labels = _row([("a", 70), ("b", 200), ("c", 330), ("d", 460)], top=110)
    y0 = labels[0][5]
    rects = {1: [(84, y0 - 3, 187, y0 + 14)]}
    _decide_marked(doc, _assign_marks(doc, labels, rects, {1: 600}))
    q = doc.questions[0]
    assert q.answer.value == {"a": True, "b": False, "c": False, "d": False}
    assert any(f.code == "pdf_unmarked_means_false" and f.severity == "error" for f in q.flags)


def test_pdf_two_highlighted_options_is_a_conflict_not_a_guess():
    from app.modules.exams.teacher.imports.readers.pdf_reader import _assign_marks, _decide_marked

    doc = _pdf_doc_with_questions("multiple_choice")
    labels = _row([("A", 70), ("B", 200), ("C", 330), ("D", 460)], top=110)
    y0 = labels[0][5]
    rects = {1: [(85, y0 - 3, 150, y0 + 14), (345, y0 - 3, 400, y0 + 14)]}
    _decide_marked(doc, _assign_marks(doc, labels, rects, {1: 600}))
    assert doc.questions[0].answer.status == "conflict"


def test_pdf_gray_or_black_shapes_are_not_marks():
    from app.modules.exams.teacher.imports.readers.pdf_reader import _is_saturated

    assert _is_saturated((0.0, 1.0, 0.0)) and _is_saturated((1.0, 1.0, 0.0)) and _is_saturated((0.0, 0.0, 1.0))
    assert not _is_saturated((0.5, 0.5, 0.5)) and not _is_saturated(0.0) and not _is_saturated((1.0, 1.0, 1.0))


def test_docx_table_verdicts_and_answer_key_lines_are_read():
    """Bảng đúng/sai trong đề của cô: hàng "a b c d" rồi hàng "S Đ Đ S"; dòng bảng đáp án "1.B 2.C 3.A"."""
    tf_table = (
        "<w:tbl>"
        + "".join("<w:tr>" + "".join(f"<w:tc>{p(run(c))}</w:tc>" for c in row) + "</w:tr>"
                  for row in (["a", "b", "c", "d"], ["S", "Đ", "Đ", "S"]))
        + "</w:tbl>"
    )
    doc = read_docx(make_docx(
        p(run("PHẦN I. Câu trắc nghiệm nhiều phương án.")),
        p(run("Câu 1. x")), p(run("A. 1"), tab(), run("B. 2"), tab(), run("C. 3"), tab(), run("D. 4")),
        p(run("Câu 2. y")), p(run("A. 1"), tab(), run("B. 2"), tab(), run("C. 3"), tab(), run("D. 4")),
        p(run("Câu 3. z")), p(run("A. 1"), tab(), run("B. 2"), tab(), run("C. 3"), tab(), run("D. 4")),
        p(run("Đáp án: 1.B 2.C 3.A")),
        p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Cho.")),
        p(run("a) x")), p(run("b) y")), p(run("c) z")), p(run("d) w")), tf_table,
    ))
    mc = doc.sections[0].questions
    assert [q.answer.value for q in mc] == ["B", "C", "A"]  # dòng phương án "A. 1 B. 2 ..." không bị đọc nhầm thành bảng
    assert doc.sections[1].questions[0].answer.value == {"a": False, "b": True, "c": True, "d": False}


# ----- lỗi bộ đọc phiên 13 đo trên 12 đề Toán -----
def test_question_label_glued_to_text_is_still_a_question():
    """"Câu 6Một ..." (không dấu sau số) trước đây bị nối vào câu 5 làm mất cả câu."""
    doc = read(
        p(run("Câu 5. Tính.")), opts(a="H"),
        p(run("Câu 6Một hộp có 5 bi.")), opts(b="H"),
    )
    assert [q.number for q in doc.questions] == [5, 6]
    assert doc.questions[1].answer.value == "B"


def test_number_in_running_text_is_not_a_question():
    doc = read(p(run("Câu 5. Tính.")), p(run("Câu 6 bạn nào đúng?")), opts(a="H"))
    assert [q.number for q in doc.questions] == [5]


def test_empty_option_template_line_does_not_change_the_kind():
    """Dòng "A. B. C. D." trống nằm trong câu trả lời ngắn không được đổi câu thành trắc nghiệm."""
    doc = read_docx(make_docx(
        p(run("PHẦN III. Câu trắc nghiệm trả lời ngắn.")),
        p(run("Câu 1. Tính.")), p(run("A. "), tab(), run("B. "), tab(), run("C. "), tab(), run("D. ")),
        p(run("Đáp án: 9")),
    ))
    q = doc.questions[0]
    assert q.kind == "short_answer" and q.answer.value == "9"


def test_option_d_glued_after_the_period_of_c_is_split():
    doc = read(p(run("Câu 1. Tính.")), p(run("A. 1"), tab(), run("B. 2"), tab(), run("C. 3."), run("D. 4.")))
    assert list(only_question(doc).options) == ["A", "B", "C", "D"]


def test_options_laid_out_in_a_table_row_are_read():
    """Đề 5 câu 7: bốn phương án nằm trong bốn ô của một bảng; trước đây bị bỏ (table_skipped + options_missing)."""
    cell = lambda t: f"<w:tc><w:p>{run(t)}</w:p></w:tc>"
    grid = f"<w:tbl><w:tr>{cell('A. 1.')}{cell('B. 2.')}{cell('C. 3.')}{cell('D. 4.')}</w:tr></w:tbl>"
    doc = read_docx(make_docx(
        p(run("PHẦN I. Câu trắc nghiệm nhiều phương án lựa chọn.")), p(run("Câu 1. Tính tiệm cận.")), grid,
    ))
    q = only_question(doc)
    assert list(q.options) == ["A", "B", "C", "D"]
    assert not any(f.code in ("table_skipped", "options_missing") for f in q.flags)


def test_pdf_without_part_heading_infers_kind_from_option_labels():
    """Đề 1 PDF vào thẳng "Câu 1" không có PHẦN I: trước đây cả 12 câu là unknown, DOCX thì có section_inferred."""
    doc = read_exam(make_pdf([[
        "Cau 1. Mot cau", "A. mot   B. hai   C. ba   D. bon",
        "Cau 2. Cau hai", "A. mot   B. hai   C. ba   D. bon",
        "Cau 3. Khong co phuong an",
    ]]), "de.pdf")
    assert [q.kind for q in doc.questions] == ["multiple_choice", "multiple_choice", "unknown"]
    assert any(f.code == "section_inferred" for f in doc.sections[0].flags)


def test_question_label_followed_by_a_tab_is_a_question():
    """Đề 1-2 thật: "Câu 6" + TAB + "Một căn phòng..." không có dấu sau số."""
    doc = read(
        p(run("Câu 5. Tính.")), opts(a="H"),
        p(run("Câu 6"), tab(), run("Một căn phòng.")), opts(b="H"),
    )
    assert [q.number for q in doc.questions] == [5, 6]


def test_number_followed_by_a_space_is_still_not_a_question():
    doc = read(p(run("Câu 5. Tính.")), p(run("Câu 6 là gì?")), opts(a="H"))
    assert [q.number for q in doc.questions] == [5]


# ----- đề vào thẳng "Câu 1" không có tiêu đề Phần I; tiêu đề đề nằm giữa dòng (tệp ĐỀ 1-2, 26/11/2026) -----
def test_untitled_questions_before_part_two_become_part_one():
    """Tệp ĐỀ 1-2 và Mã đề 101: không có dòng "PHẦN I" (kể cả trong bảng hay khung chữ), câu trắc nghiệm đứng ngay
    đầu đề. Trước đây phần mang tên "(không có tiêu đề phần)", loại unknown."""
    doc = read(
        p(run("Câu 1. Một")), opts(a="H"), p(run("Câu 2. Hai")), opts(b="H"),
        p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Ba")),
    )
    first = doc.sections[0]
    assert first.title.startswith("PHẦN I ") and first.kind == "multiple_choice"
    assert [(f.code, f.severity) for f in first.flags] == [("section_title_inferred", "info")]
    # cờ info của phần không được biến thành lỗi section_problems của cả tài liệu
    assert "section_problems" not in doc.summary()["document_flags"]


def test_untitled_section_is_not_renamed_without_a_following_part_two():
    doc = read(p(run("Câu 1. Một")), opts(a="H"), p(run("PHẦN III. Trả lời ngắn")), p(run("Câu 1. Hai")))
    assert doc.sections[0].title == "(không có tiêu đề phần)"


def test_exam_title_in_the_middle_of_a_line_starts_a_new_exam():
    """"2K9-ĐỀ 2-ÔN THI GIỮA KÌ I": trước đây không nhận là tiêu đề đề; đề 2 chỉ được tách nhờ số câu về 1
    và phần đầu đề 2 mang cờ lỗi section_inferred."""
    doc = read(
        p(run("2K9-ĐÁP ÁN-ĐỀ 1-ÔN THI GIỮA KÌ I")), p(run("Câu 1. Một")), opts(a="H"),
        p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Hai")),
        p(run("2K9-ĐỀ 2-ÔN THI GIỮA KÌ I")), p(run("Câu 1. Ba")), opts(c="H"),
        p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Bốn")),
    )
    assert [(s.exam, s.title[:7]) for s in doc.sections] == [
        (1, "PHẦN I "), (1, "PHẦN II"), (2, "PHẦN I "), (2, "PHẦN II"),
    ]
    assert not any(f.code == "section_inferred" for s in doc.sections for f in s.flags)


def test_exam_code_and_repeated_exam_number_do_not_start_a_new_exam():
    doc = read(
        p(run("ĐỀ 1")), p(run("Mã đề 101")), p(run("Câu 1. Một")), opts(a="H"),
        p(run("HƯỚNG DẪN GIẢI ĐỀ 1")), p(run("Câu 2. Hai")), opts(b="H"),
    )
    assert [(s.exam, [q.number for q in s.questions]) for s in doc.sections] == [(1, [1, 2])]


@pytest.mark.parametrize("line, number", [
    ("ĐỀ 2", 2), ("Đề số 3: Ôn tập", 3), ("2K9-ĐỀ 1-ÔN THI GIỮA KÌ I", 1), ("2K9-ĐÁP ÁN-ĐỀ 12-ÔN", 12),
    ("ĐỀ 1: ÔN TẬP MẶT CẦU", 1), ("Mã đề 101", None), ("MÃ ĐỀ 102", None),
    ("Bài toán trong đề 2 cho biết", None), ("x" * 130 + " ĐỀ 2", None),
])
def test_exam_heading_number(line, number):
    from app.modules.exams.teacher.imports.readers.headings import exam_heading_number

    assert exam_heading_number(line) == number


def test_part_heading_typed_with_combining_accents_is_recognized():
    """Bộ gõ "Unicode tổ hợp" lưu "Ầ" thành "Â" + dấu huyền; tiêu đề phần vẫn phải được nhận."""
    doc = read(p(run("PHẦN II. Câu trắc nghiệm đúng sai.")), p(run("Câu 1. Một")))
    assert doc.sections[0].kind == "true_false" and doc.sections[0].title.startswith("PHẦN II")


def test_pdf_tracks_exams_and_infers_untitled_part_one():
    """PDF MẶT CẦU: đề 1 vào thẳng "Câu 1", đề 2 có "PHẦN I" riêng. Trước đây cả tệp là một đề, phần đầu không tên."""
    doc = read_exam(make_pdf([[
        "Cau 1. Mot", "A. mot   B. hai   C. ba   D. bon",
        "Cau 2. Hai", "A. mot   B. hai   C. ba   D. bon",
        "PHAN II. Cau trac nghiem dung sai", "Cau 1. Ba",
        "PHAN I. Cau trac nghiem nhieu phuong an", "Cau 1. Bon", "Cau 2. Nam",
    ]]), "de.pdf")
    assert [(s.exam, s.title[:7], len(s.questions)) for s in doc.sections] == [
        (1, "PHẦN I ", 2), (1, "PHAN II", 1), (2, "PHAN I.", 2),
    ]
    assert doc.sections[0].kind == "multiple_choice"


def test_pdf_numbering_restart_without_heading_starts_a_new_section():
    doc = read_exam(make_pdf([["Cau 1. a", "Cau 2. b", "Cau 1. c"]]), "de.pdf")
    assert [[q.number for q in s.questions] for s in doc.sections] == [[1, 2], [1]]
    assert any(f.code == "section_inferred" and f.severity == "error" for f in doc.sections[1].flags)
    assert not any(f.code == "duplicate_number" for q in doc.questions for f in q.flags)


# ----- PDF đúng/sai: dấu tô chỉ được tin khi lời giải độc lập xác nhận đủ từng ý -----
def _tf_from_highlight_then_solution(statements: dict[str, bool]):
    from app.modules.exams.teacher.imports.readers.model import Question, Section
    from app.modules.exams.teacher.imports.readers.pdf_reader import _apply_solution_answers, _assign_marks, _decide_marked

    doc = _pdf_doc_with_questions("true_false")
    labels = _row([("a", 70), ("b", 200), ("c", 330), ("d", 460)], top=110)
    y0 = labels[0][5]
    rects = {1: [(84, y0 - 3, 187, y0 + 14)]}  # chỉ ý a được tô
    _decide_marked(doc, _assign_marks(doc, labels, rects, {1: 600}))
    solved = Question(number=1, kind="true_false", solution_statements=statements)
    _apply_solution_answers(doc, [Section(title="PHẦN", kind="true_false", questions=[solved])], 5)
    return doc.questions[0]


def test_pdf_true_false_highlight_confirmed_by_solution_drops_the_review_flag():
    q = _tf_from_highlight_then_solution({"a": True, "b": False, "c": False, "d": False})
    assert (q.answer.status, q.answer.sources) == ("suggested", ["highlight", "solution"])
    assert not any(f.code == "pdf_unmarked_means_false" for f in q.flags)


def test_pdf_true_false_highlight_contradicted_by_solution_keeps_the_flag_and_conflicts():
    """Ý d không thấy tô (dấu trên ảnh công thức có thể bị mất) nhưng lời giải ghi d) Đúng."""
    q = _tf_from_highlight_then_solution({"a": True, "b": False, "c": False, "d": True})
    assert q.answer.status == "conflict" and q.needs_review
    assert {"pdf_unmarked_means_false", "answer_sources_disagree"} <= {f.code for f in q.flags}


def test_pdf_true_false_incomplete_solution_does_not_confirm_the_highlight():
    q = _tf_from_highlight_then_solution({"a": True, "b": False})
    assert q.answer.sources == ["highlight"] and q.needs_review
    assert any(f.code == "pdf_unmarked_means_false" and f.severity == "error" for f in q.flags)


def test_pdf_conflicting_highlight_is_not_overwritten_by_the_solution():
    """Hai phương án cùng được tô là xung đột: lời giải không được lặng lẽ thay bằng một gợi ý."""
    from app.modules.exams.teacher.imports.readers.model import Question
    from app.modules.exams.teacher.imports.readers.pdf_reader import _apply_inline, _assign_marks, _decide_marked

    doc = _pdf_doc_with_questions("multiple_choice")
    labels = _row([("A", 70), ("B", 200), ("C", 330), ("D", 460)], top=110)
    y0 = labels[0][5]
    rects = {1: [(85, y0 - 3, 150, y0 + 14), (345, y0 - 3, 400, y0 + 14)]}
    _decide_marked(doc, _assign_marks(doc, labels, rects, {1: 600}))
    q = doc.questions[0]
    _apply_inline(doc, {id(q): Question(number=1, kind="multiple_choice", solution_choice="C")})
    assert q.answer.status == "conflict" and "solution" in q.answer.sources


# ----- PDF quét, .doc, .xlsx: báo rõ cô cần làm gì -----
def test_pdf_mostly_scanned_is_flagged_with_advice():
    doc = read_exam(make_pdf([["Cau 1. Mot cau hoi co du chu de doc duoc"], [""], [""]]), "quet.pdf")
    flag = next(f for f in doc.flags if f.code == "mostly_scanned")
    assert flag.severity == "error" and "2/3" in flag.message and ".docx" in flag.message


def test_pdf_scan_message_tells_the_teacher_what_to_do():
    doc = read_exam(make_pdf([[""]]), "quet.pdf")
    assert ".docx" in next(f for f in doc.flags if f.code == "no_text_layer").message


def test_legacy_doc_and_xlsx_messages_tell_the_teacher_what_to_do():
    with pytest.raises(UnsupportedFormatError, match=r"\.docx"):
        read_exam(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\0" * 100)
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("xl/workbook.xml", "<workbook/>")
    with pytest.raises(UnsupportedFormatError, match="Excel"):
        read_exam(buf.getvalue())


def test_docx_bai_heading_and_numbered_steps_are_distinct():
    doc = read_docx(make_docx(
        p(run("1. Tìm tập xác định.")), p(run("2. Lập bảng biến thiên.")),
        p(run("Bài 1. [[LMS:f-123|-|2]] Tính 1+1.")), opts(b="H"),
        p(run("Bài 2: Tính 1+2.")), opts(c="H"),
    ))
    assert [q.number for q in doc.questions] == [1, 2]
    assert doc.questions[0].import_tags == {"knowledge": "f-123", "type": "-", "level": "2"}
    assert [q.answer.value for q in doc.questions] == ["B", "C"]

def test_verify_vector_conflicts_only_when_unique():
    from app.modules.exams.teacher.imports.readers.model import Block, Question
    from app.modules.exams.teacher.imports.readers.vector_check import verified_vector_choice

    def formula(value):
        import re
        return Block("formula", latex=re.sub(r"[A-Z]{2}|0", lambda m: "\\overrightarrow{" + m[0] + "}", value))

    def options(*values):
        return {label: [formula(v)] for label, v in zip("ABCD", values)}

    q = Question(1, "multiple_choice", [
        Block("text", "Cho tam giác "), Block("formula", latex="WUV"),
        Block("text", ". Chọn phát biểu đúng trong các phát biểu sau."),
    ], options("WU+UV=VW", "WV+VU=UW", "WU-UV=WV", "WU+UV=WV"))
    assert verified_vector_choice(q) == "D"
    q.options["A"] = [formula("VW+WU=VU")]
    assert verified_vector_choice(q) is None

    q.stem = [Block("text", "Vectơ tổng "), formula("MN+PQ+RN+NP+QR"), Block("text", " bằng:")]
    q.options = options("NM", "MN", "PQ", "RN")
    assert verified_vector_choice(q) == "B"
    q.stem[0].text = "Vectơ tổng không "
    assert verified_vector_choice(q) is None

    q.stem = [Block("text", "Cho tam giác "), Block("formula", latex="ABC"), Block("text", " và điểm "),
              Block("formula", latex="M"), Block("text", " thỏa mãn điều kiện "), formula("MA-MB+MC=0"),
              Block("text", ". Mệnh đề nào sau đây đúng?")]
    q.options = options("MA=BC", "MA=CB", "MA=AB", "MA=AC")
    assert verified_vector_choice(q) == "B"
    q.options["A"][0].latex_unverified.append("unknown")
    assert verified_vector_choice(q) is None
