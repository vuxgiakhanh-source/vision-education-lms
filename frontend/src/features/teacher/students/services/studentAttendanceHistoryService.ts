import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentAttendanceSummary = {
    present: number
    absent: number
    percent: number | null
    recent_absences: number
    recent_total: number
    absence_warning: boolean
}

export type StudentAttendanceHistory = StudentAttendanceSummary & {
    sessions: { session_id: number; class_id: number; grade: number; current_grade: boolean; class_name: string; starts_at: string; present: boolean }[]
    moves: { kind: 'temporary' | 'permanent'; from_class: string; to_class: string; at: string }[]
}

export async function getStudentAttendanceHistory(studentId: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAttendanceHistory>(`/teacher/students/${studentId}/attendance`, { signal })
    return data
}
