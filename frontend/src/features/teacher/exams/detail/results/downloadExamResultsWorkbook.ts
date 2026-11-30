import writeExcelFile from 'write-excel-file/browser'
import { formatDayMonthYear } from '../../../../../lib/date'
import type { TeacherExamResult } from './teacherExamResultsService'

export async function downloadExamResultsWorkbook(examId: number, rows: TeacherExamResult[]) {
    const headers = ['Mã học sinh', 'Họ và tên', 'Lớp', 'Lượt làm', 'Giờ nộp', 'Điểm thi', 'Điểm tối đa']
    const header = headers.map(value => ({ value, fontWeight: 'bold' as const, backgroundColor: '#EAF1FB' as const }))
    const data = rows.map(row => [
        row.student_id,
        row.full_name,
        row.class_name ?? 'Giao riêng',
        row.attempt_no,
        row.submitted_at ? `${formatDayMonthYear(row.submitted_at.slice(0, 10))} ${row.submitted_at.slice(11, 16)}` : null,
        row.score == null ? null : Number(row.score),
        row.max_score == null ? null : Number(row.max_score),
    ])
    await writeExcelFile([header, ...data], {
        sheet: 'Bảng điểm',
        stickyRowsCount: 1,
        columns: [13, 28, 15, 11, 20, 12, 14].map(width => ({ width })),
    }).toFile(`ket-qua-ky-thi-${examId}.xlsx`)
}
