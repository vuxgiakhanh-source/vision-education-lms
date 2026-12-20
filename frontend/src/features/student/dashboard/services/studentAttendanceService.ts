import { isAxiosError } from 'axios'
import { getAccessToken } from '../../../auth/session/accessToken'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentAttendanceLesson = {
    id: number
    topic: string
    class_name: string | null
    grade?: number | null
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

export async function getAttendanceOverview(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAttendanceResponse & { totals: StudentAttendanceTotals }>(
        '/student/attendance/overview', { signal },
    )
    return data
}

export async function getStudentAttendance(signal?: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentAttendanceResponse>('/student/attendance/current', { signal })
    return data
}

export async function checkInStudent(sessionId: number) {
    const token = getAccessToken()
    const send = () => authenticatedApi.put<StudentAttendanceResponse>(`/student/attendance/${sessionId}/check-in`)
    try {
        return (await send()).data
    } catch (error) {
        if (!isAxiosError(error) || error.code !== 'ERR_NETWORK' || !token || getAccessToken() !== token) throw error
        // The server may have committed before the connection dropped. Reconcile before retrying once.
        const current = await getStudentAttendance()
        if (getAccessToken() !== token || current.lesson?.id !== sessionId) throw error
        if (current.lesson.state === 'present') return current
        if (current.lesson.state !== 'open') throw error
        return (await send()).data
    }
}
