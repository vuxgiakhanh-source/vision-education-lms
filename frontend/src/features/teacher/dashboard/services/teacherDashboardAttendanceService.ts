import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type WeeklyAttendanceClass = {
    class_id: number
    class_name: string
    present: number
    absent: number
}

export async function getWeeklyAttendanceTotals(signal: AbortSignal) {
    const { data } = await authenticatedApi.get<WeeklyAttendanceClass[]>('/teacher/classes/attendance/weekly-totals', { signal })
    return data
}
