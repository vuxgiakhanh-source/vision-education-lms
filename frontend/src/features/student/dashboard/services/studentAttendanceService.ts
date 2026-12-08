import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentAttendanceLesson = {
    id: number
    topic: string
    teaching_week: number | null
    starts_at: string
    ends_at: string
    state: 'upcoming' | 'open' | 'present' | 'closed'
}

export type StudentAttendanceResponse = {
    server_now: string
    lesson: StudentAttendanceLesson | null
}

export async function getStudentAttendance(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAttendanceResponse>('/student/attendance/current', { signal })
    return data
}

export async function checkInStudent(sessionId: number) {
    const { data } = await authenticatedApi.put<StudentAttendanceResponse>(`/student/attendance/${sessionId}/check-in`)
    return data
}
