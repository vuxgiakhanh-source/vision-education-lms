import { saveWorkbook } from '../../../../../lib/workbook'
import type { TeacherExamResult, TeacherExamResultExportRow } from './services/teacherExamResultsService'

function fileNamePart(value: string, maxLength: number) {
    const cleaned = Array.from(value.replace(/[<>:"/\\|?*]/g, ' '))
        .filter(char => char.charCodeAt(0) >= 32)
        .join('').replace(/\s+/g, ' ').trim()
    return cleaned.slice(0, maxLength).replace(/[.\s]+$/, '')
}

/** API trả giờ trung tâm, chỉ cần đổi cách viết sang 24/12/2026 19:05. */
const dateTime = (value: string) => value.slice(0, 10).split('-').reverse().join('/') + ' ' + value.slice(11, 16)

export async function downloadExamResultsWorkbook(rows: (TeacherExamResultExportRow & Partial<TeacherExamResult>)[], { title, opensAt, selectedClass, filteredByName, history }: {
    title: string
    opensAt: string
    selectedClass: string
    filteredByName: boolean
    /** Xuất mọi lượt đã nộp, mỗi lượt một dòng nên cần thêm số lượt và giờ nộp. */
    history: boolean
}) {
    const date = opensAt.slice(0, 10).split('-').reverse().join('-')
    const parts = ['Bảng điểm', fileNamePart(title, 100) || 'Kỳ thi', fileNamePart(selectedClass, 50), date,
        history ? 'Mọi lượt' : '', filteredByName ? 'Đã lọc' : '']
    await saveWorkbook(parts.filter(Boolean).join(' - '), [{
        name: 'Bảng điểm',
        columns: [
            { label: 'Mã HS', width: 10 }, { label: 'Họ và tên', width: 30 }, { label: 'Lớp', width: 20 }, { label: 'Trường', width: 30 },
            { label: 'Ngày sinh', width: 14, kind: 'date' },
            ...(history ? [{ label: 'Lượt', width: 8, kind: 'number' as const }, { label: 'Nộp lúc', width: 18 }] : []),
            { label: 'Điểm', width: 10, kind: 'number' }, { label: 'Thang điểm', width: 12, kind: 'number' },
        ],
        rows: rows.map(row => [
            'HS' + row.student_id, row.full_name, row.class_name, row.school_name, row.date_of_birth,
            ...(history ? [row.attempt_no, row.submitted_at && dateTime(row.submitted_at)] : []),
            row.score == null ? null : Number(row.score), row.max_score == null ? null : Number(row.max_score),
        ]),
    }])
}
