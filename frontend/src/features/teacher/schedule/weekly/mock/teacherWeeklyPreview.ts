import { addCalendarDays } from '../../../../../lib/date'
import { toTeacherSessionRecord } from '../../../sessions/services/teacherSessionService'
import { toScheduledTeacherSession } from '../../services/teacherScheduleSession'

const weekStart = '2026-11-23'
const today = '2026-11-28'
const timeRanges = {
    morning: ['07:30:00', '09:00:00'],
    afternoon: ['14:00:00', '15:30:00'],
    evening: ['18:00:00', '19:30:00'],
} as const

const lessons = [
    [0, 'evening', 10, 'A', 12, 'Hàm số bậc hai'],
    [1, 'afternoon', 11, 'A', 14, 'Giới hạn dãy số'],
    [3, 'evening', 12, 'A', 18, 'Cực trị của hàm số'],
    [4, 'evening', 11, 'B', 14, 'Cấp số cộng'],
    [5, 'morning', 12, 'B', 19, 'Đường tiệm cận'],
    [5, 'afternoon', 10, 'B', 13, 'Dấu của tam thức bậc hai'],
    [5, 'evening', 11, 'C', 15, 'Cấp số nhân'],
    [6, 'morning', 10, 'C', 11, 'Phương trình bậc hai'],
    [6, 'afternoon', 12, 'C', 17, 'Đạo hàm và ứng dụng'],
] as const

const sessions = lessons.map(([day, shift, grade, group, teachingWeek, topic], index) => {
    const date = addCalendarDays(weekStart, day)
    const [start, end] = timeRanges[shift]
    return toScheduledTeacherSession(toTeacherSessionRecord({
        id: index + 1,
        class_name: `Toán ${grade}${group}`,
        grade,
        teaching_week: teachingWeek,
        topic,
        starts_at: `${date}T${start}`,
        ends_at: `${date}T${end}`,
    }))
})

export const teacherWeeklyPreview = {
    weekStart,
    today,
    sessions,
    upcoming: sessions.find(session => session.startsAt >= `${today}T10:00:00`) ?? null,
}
