import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentAttendanceLesson = {
    id: number
    topic: string
    class_name: string | null
    teaching_week: number | null
    starts_at: string
    ends_at: string
    state: 'upcoming' | 'open' | 'present' | 'absent' | 'teacher_controlled' | 'closed'
}

export type StudentAttendanceResponse = {
    server_now: string
    lesson: StudentAttendanceLesson | null
}

export type StudentAttendanceTotals = { present: number; absent: number }

export async function getStudentAttendanceTotals(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAttendanceTotals>('/student/attendance/totals', { signal })
    return data
}

export async function getStudentAttendance(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAttendanceResponse>('/student/attendance/current', { signal })
    return data
}

export async function checkInStudent(sessionId: number) {
    const { data } = await authenticatedApi.put<StudentAttendanceResponse>(`/student/attendance/${sessionId}/check-in`)
    return data
}
