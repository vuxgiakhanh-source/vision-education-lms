import { downloadBlob } from '../../../../../lib/downloadBlob'
import type { ClassGrades } from '../../grades/services/classGradesService'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type Learner = {
    id: number; name: string; classroom: string; birthDate: string | null
    score: number | null; present: number; absent: number; missing: number
}
export type Period = {
    students: Learner[]
}
export type Report = {
    exams: ClassGrades['exams']
    cells: Record<number, ClassGrades['students'][number]['cells']>
    trend: { month: string; score: number | null }[]
    current: Period
    previous: Period
}
const url = '/teacher/reports/classes'

export type ReportSummary = Pick<Report, 'trend' | 'current' | 'previous'>

export async function getReportSummary(month: string, classId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<ReportSummary>(url, { params: { month, class_id: classId, summary: true }, signal })).data
}

export async function getReport(month: string, classId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<Report>(url, { params: { month, class_id: classId }, signal })).data
}

export type ExportSection = 'grades' | 'attendance' | 'notes'

type TeachingWeek = { week: number; first: string; last: string }

export async function getReportWeeks(classIds: number[], signal: AbortSignal) {
    const params = new URLSearchParams()
    for (const id of classIds) params.append('class_id', String(id))
    return (await authenticatedApi.get<TeachingWeek[]>(url + '/weeks', { params, signal })).data
}

export async function exportReport(month: string, classIds: number[], sessionId: number | null,
    sections: ExportSection[], fileType: 'xlsx' | 'pdf', caption: string) {
    if (!classIds.length) throw new Error('Chưa chọn lớp')
    const classId = classIds.length === 1 ? classIds[0] : null
    const params = new URLSearchParams({ month, file_type: fileType })
    for (const id of classIds) params.append('class_id', String(id))
    if (sessionId !== null) params.set(!classId ? 'week' : 'session_id', String(sessionId))
    for (const section of sections) params.append('sections', section)
    const { data } = await authenticatedApi.get<Blob>(url + '/export', {
        params, responseType: 'blob', timeout: 60000,
    })
    const period = month + (sessionId === null ? '' : classId ? ' - một buổi' : ' - buổi ' + sessionId)
    downloadBlob(data, `Báo cáo - ${caption.replace(/[\\/:*?"<>|]/g, '-')} - ${period}.${fileType}`)
}
