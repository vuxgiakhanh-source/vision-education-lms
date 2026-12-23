import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import { scoreFormat } from '../../../../lib/score'
import type { StudentAttendanceSummary } from './studentAttendanceHistoryService'
import { empty, unassigned, type Row } from '../studentRows'

const url = '/teacher/students'
export type DirectoryEntry = {
    id: number
    full_name: string
    date_of_birth?: string | null
    phone_number: string
    parent_phone: string | null
    school_name: string | null
    classroom: string | null
    classroom_id: number | null
    classroom_grade: number | null
    withdrawn_at: string | null
    finished?: boolean
    is_active?: boolean
    average_score: number | null
    needs_attention: boolean
    score_warning: boolean
    attendance: StudentAttendanceSummary | null
    grade: number
}

export async function directory(signal: AbortSignal, activeOnly = false): Promise<Row[]> {
    const { data } = await authenticatedApi.get<DirectoryEntry[]>(url, { signal })
    return directoryRows(activeOnly
        ? data.filter(student => student.is_active !== false && !student.finished && !student.withdrawn_at)
        : data)
}

export function directoryRows(data: DirectoryEntry[]) {
    return data.map(student => {
        const studyStatus = student.withdrawn_at ? 'Đã nghỉ học' : student.classroom ? 'Đang học'
            : student.finished ? 'Đã học xong' : unassigned
        const group = studyStatus === 'Đang học' ? student.classroom ?? unassigned : studyStatus
        const score = student.average_score == null ? '—' : scoreFormat.format(student.average_score)
        const alert = student.needs_attention
        const attendance = student.attendance
        const percent = attendance?.percent ?? null
        const absenceReason = attendance?.absence_warning
            ? 'Vắng 2 buổi liên tiếp' : undefined
        return {
            studyStatus,
            ...empty, birthDate: student.date_of_birth, id: 'HS' + student.id, name: student.full_name, group, score, alert, percent,
            classroom: studyStatus === 'Đang học' && student.classroom_id != null && student.classroom_grade != null
                ? { id: String(student.classroom_id), grade: student.classroom_grade } : undefined,
            absenceReason, scoreWarning: student.score_warning,
            profile: {
                studentId: student.id,
                name: student.full_name, phone: student.phone_number,
                guardian: student.parent_phone ?? 'Chưa cập nhật',
                meta: [group, 'Khối ' + student.grade, student.school_name].filter(Boolean).join(' · '),
                percent: percent ?? 0, present: attendance ? `${attendance.present}/${attendance.present + attendance.absent}` : 'Chưa có dữ liệu', score, alert,
                other: '—', note: '', records: [],
            },
        } satisfies Row
    })
}
