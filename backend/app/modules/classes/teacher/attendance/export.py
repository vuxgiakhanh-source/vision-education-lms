"""Dựng tệp Excel điểm danh tháng từ dữ liệu `TeacherAttendanceService.month_report`."""
from io import BytesIO

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from .schemas import MonthAttendance

LABELS = {"present": "Có mặt", "absent": "Vắng", "moved": "Đổi buổi", "unmarked": "Chưa điểm danh"}
FILLS = {
    "present": PatternFill("solid", fgColor="DCF3E7"),
    "absent": PatternFill("solid", fgColor="FDE2E1"),
    "moved": PatternFill("solid", fgColor="FDF1D6"),
}
HEADER_FILL = PatternFill("solid", fgColor="E5EDFF")
THIN = Side(style="thin", color="C9D8EE")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
FIXED_COLUMNS = ("STT", "Mã HS", "Họ và tên")
TOTALS = (("Có mặt", "Có mặt"), ("Vắng", "Vắng"), ("Đổi buổi", "Đổi buổi*"))


def build_month_workbook(report: MonthAttendance) -> bytes:
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = f"Tháng {report.month:02d}-{report.year}"
    title = f"Điểm danh lớp {report.class_name} · tháng {report.month:02d}/{report.year}"
    sheet.append([title])
    sheet["A1"].data_type = "s"
    sheet["A1"].font = Font(bold=True, size=14)

    session_headers = [
        f"Buổi {session.teaching_week if session.teaching_week is not None else '—'}\n{session.starts_at:%d/%m}"
        + ("" if session.started else "\n(chưa học)")
        for session in report.sessions
    ]
    header = [*FIXED_COLUMNS, *session_headers, *(label for _, label in TOTALS)]
    sheet.append(header)
    for column in range(1, len(header) + 1):
        cell = sheet.cell(row=2, column=column)
        cell.font = Font(bold=True)
        cell.fill = HEADER_FILL
        cell.border = BORDER
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    sheet.row_dimensions[2].height = 48

    first_session = len(FIXED_COLUMNS) + 1
    last_session = first_session + len(report.sessions) - 1
    for index, student in enumerate(report.students, start=1):
        row = index + 2
        values: list[object] = [index, f"HS{student.student_id}", student.full_name]
        for session in report.sessions:
            cell = student.cells.get(session.id)
            values.append(LABELS[cell.status] if cell else None)
        sheet.append(values)
        # Tên do người dùng nhập: ép kiểu văn bản để "=1+1" không bị Excel chạy như công thức.
        name_cell = sheet.cell(row=row, column=3)
        name_cell.value = student.full_name
        name_cell.data_type = "s"
        for offset, session in enumerate(report.sessions):
            data = student.cells.get(session.id)
            target = sheet.cell(row=row, column=first_session + offset)
            target.alignment = Alignment(horizontal="center")
            if data is None:
                continue
            if data.status in FILLS:
                target.fill = FILLS[data.status]
            destination = f"Học buổi: {data.destination}" if data.status == "moved" and data.destination else None
            if destination and data.moved_result:
                destination += f" · {LABELS[data.moved_result]}"
            remarks = [destination, data.note]
            text = "\n".join(remark for remark in remarks if remark)
            if text:
                target.comment = Comment(text, "Vision Education")
        for total_index, (label, _) in enumerate(TOTALS):
            column = last_session + 1 + total_index
            if report.sessions:
                span = f"{get_column_letter(first_session)}{row}:{get_column_letter(last_session)}{row}"
                sheet.cell(row=row, column=column, value=f'=COUNTIF({span},"{label}")')
            else:
                sheet.cell(row=row, column=column, value=0)
            sheet.cell(row=row, column=column).alignment = Alignment(horizontal="center")
        for column in range(1, len(header) + 1):
            sheet.cell(row=row, column=column).border = BORDER

    note_row = len(report.students) + 4
    sheet.cell(row=note_row, column=1, value=(
        "* Đổi buổi: em học bài tuần đó ở buổi của lớp khác (xem ghi chú trong ô). "
        "Ô trống: em chưa thuộc lớp ở buổi đó hoặc buổi chưa diễn ra."
    )).font = Font(italic=True, color="4B6284")
    if not report.students:
        sheet.cell(row=3, column=1, value="Tháng này lớp chưa có buổi đã diễn ra.")

    widths = {1: 6, 2: 10, 3: 28}
    for column in range(1, len(header) + 1):
        sheet.column_dimensions[get_column_letter(column)].width = widths.get(column, 11)
    sheet.freeze_panes = sheet.cell(row=3, column=first_session)
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()
