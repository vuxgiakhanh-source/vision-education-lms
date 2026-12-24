from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter


WIDTHS = {"Lớp": 34, "Mã HS": 10, "Học sinh": 30, "Bài thi": 40, "Trạng thái": 26, "Nội dung": 60}
CENTERED = {"Bài tính điểm", "Điểm TB / 10", "Kết quả / 10"}
LINE = Side(style="thin", color="C9D8EE")
BORDER = Border(left=LINE, right=LINE, top=LINE, bottom=LINE)


def month_summary(data) -> bytes:
    """Bảng tổng hợp tháng của một lớp."""
    book = Workbook()
    sheet = book.active
    sheet.title = "Tổng hợp"
    sheet.append(["Mã HS", "Họ tên", "Lớp", "Có mặt", "Vắng", "Điểm TB", "Bài chưa nộp"])
    for row in data["students"]:
        sheet.append([f"HS{row['id']}", row["name"], row["classroom"], row["present"], row["absent"],
                      row["score"], row["missing"]])
        for col in (2, 3):
            sheet.cell(sheet.max_row, col).data_type = "s"
    for col, width in zip("ABCDEFG", (14, 36, 24, 14, 14, 14, 18)):
        sheet.column_dimensions[col].width = width
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="184482")
    sheet.freeze_panes = "A2"
    sheet.auto_filter.ref = sheet.dimensions
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def excel(title, tables):
    book = Workbook()
    book.remove(book.active)
    for name, columns, rows in tables:
        sheet = book.create_sheet(name)
        sheet.append([title])
        last = get_column_letter(len(columns))
        sheet.merge_cells(f'A1:{last}1')
        sheet.append(columns)
        for row in rows or [['Chưa có dữ liệu']]:
            sheet.append(row)
        for index, label in enumerate(columns, 1):
            sheet.column_dimensions[get_column_letter(index)].width = WIDTHS.get(label, 18)
        for row in sheet:
            for cell in row:
                if isinstance(cell.value, str):
                    cell.data_type = 's'
                if cell.row == 1:
                    cell.font = Font(bold=True, size=14)
                    continue
                centered = cell.row == 2 or columns[cell.column - 1] in CENTERED
                cell.alignment = Alignment(wrap_text=True, vertical='center', horizontal='center' if centered else None)
                cell.border = BORDER
                if cell.row == 2:
                    cell.font = Font(bold=True, color='FFFFFF')
                    cell.fill = PatternFill('solid', fgColor='184482')
        sheet.freeze_panes = 'A3'
        sheet.auto_filter.ref = f'A2:{last}{sheet.max_row}'
    out = BytesIO()
    book.save(out)
    return out.getvalue()


def pdf(title, tables):
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import LongTable, Paragraph, SimpleDocTemplate, Spacer

    font = 'ReportVietnamese'
    if font not in pdfmetrics.getRegisteredFontNames():
        for path in (Path(__file__).with_name('DejaVuSans.ttf'), 'C:/Windows/Fonts/arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
                     '/System/Library/Fonts/Supplemental/Arial.ttf'):
            if Path(path).is_file():
                pdfmetrics.registerFont(TTFont(font, path))
                break
        else:
            raise FileNotFoundError('Missing Arial or DejaVu Sans')
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=A4, leftMargin=30, rightMargin=30, topMargin=36, bottomMargin=36,
                            title=title)
    body = ParagraphStyle('body', fontName=font, fontSize=9, leading=13, textColor=colors.HexColor('#142d52'))
    header = ParagraphStyle('header', parent=body, textColor=colors.white)
    heading = ParagraphStyle('heading', parent=body, fontSize=14, leading=20, spaceAfter=8, keepWithNext=True)
    story = [Paragraph(escape(title), heading)]
    for name, columns, rows in tables:
        story.append(Paragraph(name, heading))
        values = [[Paragraph(text, header) for text in columns]]
        for row in rows or [['Chưa có dữ liệu'] + [''] * (len(columns) - 1)]:
            values.append([Paragraph(escape(str(cell if cell is not None else '—')).replace('\n', '<br/>'), body)
                           for cell in row])
        widths = [82, 119, 137, 184] if len(columns) == 4 else [102, 73, 98, 109, 140]
        story.append(LongTable(values, colWidths=widths, repeatRows=1, splitInRow=1, style=[
            ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#184482')),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#eff5fc')]),
            ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6)]))
        story.append(Spacer(1, 14))
    doc.build(story)
    return out.getvalue()
