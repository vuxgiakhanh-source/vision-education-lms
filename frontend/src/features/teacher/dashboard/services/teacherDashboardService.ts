import { getTeacherWeeklySchedule } from '../../schedule/weekly/services/teacherWeeklyScheduleService'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

type AttentionSummary = {
    total: number
    students: {
        id: number
        name: string
        group: string
        score_warning: boolean
        absence_warning: boolean
        reminded: boolean
        version: string
    }[]
}

export async function loadAttention(_today: string, signal: AbortSignal) {
    return (await authenticatedApi.get<AttentionSummary>('/teacher/dashboard/attention', { signal })).data
}

export async function remindStudent(id: number, version: string) {
    await authenticatedApi.put(`/teacher/dashboard/attention/${id}/reminder`, { version })
}

type TeacherTasks = {
    /** Buổi đã hết giờ mà cả lớp bị ghi Vắng. */
    attendance: { session_id: number; class_name: string; grade: number; date: string }[]
    materials: { session_id: number; grade: number; week: number; date: string }[]
    period: string
    unpaid: number | null
}

export async function loadTasks(_today: string, signal: AbortSignal) {
    return (await authenticatedApi.get<TeacherTasks>('/teacher/dashboard/tasks', { signal })).data
}

export type WeeklyAttendanceClass = {
    class_id: number
    class_name: string
    grade: number
    present: number
    absent: number
    /** false: lớp đã kết thúc trong tuần này, chỉ giữ để cộng điểm danh của tuần. */
    active: boolean
}

async function getWeeklyAttendanceTotals(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<WeeklyAttendanceClass[]>('/teacher/classes/attendance/weekly-totals', { signal })
    return data
}

export async function loadTodaySessions(today: string, signal: AbortSignal) {
    const week = await getTeacherWeeklySchedule(today, signal)
    return week.sessions.filter(session => session.date === today)
}

export function loadAttendance(_today: string, signal: AbortSignal) {
    return getWeeklyAttendanceTotals(signal)
}
