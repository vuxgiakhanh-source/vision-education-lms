import writeExcelFile from 'write-excel-file/browser'
import type { TeacherExamResultExportRow } from './services/teacherExamResultsService'

function fileNamePart(value: string, maxLength: number) {
    const cleaned = Array.from(value.replace(/[<>:"/\\|?*]/g, ' '))
        .filter(char => char.charCodeAt(0) >= 32)
        .join('').replace(/\s+/g, ' ').trim()
    return cleaned.slice(0, maxLength).replace(/[.\s]+$/, '')
}

export async function downloadExamResultsWorkbook(rows: TeacherExamResultExportRow[], { title, opensAt, selectedClass, filteredByName }: {
    title: string
    opensAt: string
    selectedClass: string
    filteredByName: boolean
}) {
    const headers = ['Họ và tên', 'Lớp', 'Trường', 'Ngày sinh', 'Điểm']
    const header = headers.map(value => ({ value, fontWeight: 'bold' as const, backgroundColor: '#EAF1FB' as const }))
    const data = rows.map(row => [
        row.full_name,
        row.class_name,
        null, // Hồ sơ học sinh hiện chưa lưu tên trường.
        row.date_of_birth ? { value: new Date(`${row.date_of_birth}T00:00:00Z`), format: 'dd/mm/yyyy' } : null,
        row.score == null ? null : Number(row.score),
    ])
    const date = opensAt.slice(0, 10).split('-').reverse().join('-')
    const parts = ['Bảng điểm', fileNamePart(title, 100) || 'Kỳ thi', fileNamePart(selectedClass, 50), date,
        filteredByName ? 'Đã lọc' : '']
    await writeExcelFile([header, ...data], {
        sheet: 'Bảng điểm',
        stickyRowsCount: 1,
        columns: [30, 20, 30, 16, 12].map(width => ({ width })),
    }).toFile(`${parts.filter(Boolean).join(' - ')}.xlsx`)
}
