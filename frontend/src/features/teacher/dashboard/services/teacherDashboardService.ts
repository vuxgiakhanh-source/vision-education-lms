import { getTeacherWeeklySchedule } from '../../schedule/weekly/services/teacherWeeklyScheduleService'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type WeeklyAttendanceClass = {
    class_id: number
    class_name: string
    grade: number
    present: number
    absent: number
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
