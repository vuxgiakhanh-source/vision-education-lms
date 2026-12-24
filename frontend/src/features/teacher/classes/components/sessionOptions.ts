import { formatDayMonthYear } from '../../../../lib/date'
import type { TeacherSessionRecord } from '../../sessions/types/teacherSessionTypes'

export type Choice = { id: string | number; week: string; date: string; time: string }

export function lessonOptions(sessions: TeacherSessionRecord[]) {
    return sessionOptions(sessions.map(row => ({
        id: row.id, week: row.teachingWeek ? `Buổi ${row.teachingWeek}` : '',
        date: formatDayMonthYear(row.date), time: row.timeRange,
    })))
}

export function sessionOptions(choices: Choice[]) {
    const counts = new Map<string, number>()
    for (const { date } of choices) counts.set(date, (counts.get(date) ?? 0) + 1)
    return choices.map(({ id, week, date, time }) => {
        const hour = (counts.get(date) ?? 0) > 1 ? time.match(/\d{2}:\d{2}/)?.[0] : undefined
        return { id, label: [week, date, hour].filter(Boolean).join(' · ') }
    })
}
