// Giờ trung tâm (Việt Nam, không đổi giờ mùa hè). API gửi và nhận giờ trung tâm không kèm offset.
export const CENTER_TIME_ZONE = 'Asia/Ho_Chi_Minh'
const CENTER_UTC_OFFSET = '+07:00'
const CENTER_UTC_OFFSET_MS = 7 * 3_600_000

const centerDateFormat = new Intl.DateTimeFormat('sv-SE', {
    timeZone: CENTER_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
})

export function formatCenterDate(date: Date): string {
    return centerDateFormat.format(date)
}

// Thời điểm theo giờ trung tâm dạng YYYY-MM-DDTHH:MM:SS, cùng dạng API dùng cho giờ mở/đóng kỳ thi.
export function formatCenterDateTime(date: Date): string {
    return new Date(date.getTime() + CENTER_UTC_OFFSET_MS).toISOString().slice(0, 19)
}

export function parseCenterDateTime(value: string): number {
    const hasOffset = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
    return Date.parse(hasOffset ? value : value + CENTER_UTC_OFFSET)
}

// Số phút giữa hai thời điểm giờ trung tâm dạng YYYY-MM-DDTHH:MM[:SS]; NaN nếu chuỗi không hợp lệ.
export function minutesBetweenCenterTimes(start: string, end: string): number {
    return (parseCenterDateTime(end) - parseCenterDateTime(start)) / 60_000
}

/** Ngày xa nhất được xếp lịch: cùng ngày của 2 năm sau theo giờ trung tâm (29/02 thành 28/02), khớp giới hạn backend. */
export function scheduleHorizon(now: Date = new Date()): string {
    const [year, month, day] = formatCenterDate(now).split('-')
    return `${Number(year) + 2}-${month}-${month === '02' && day === '29' ? '28' : day}`
}

export function formatLocalDate(date: Date): string {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

export function addCalendarDays(date: string, days: number): string {
    const [year, month, day] = date.split('-').map(Number)
    const shiftedDate = new Date(year, month - 1, day + days)
    return formatLocalDate(shiftedDate)
}

export function formatWeekLabel(weekStart: string): string {
    const weekEnd = addCalendarDays(weekStart, 6)
    const [startYear, startMonth, startDay] = weekStart.split('-')
    const [endYear, endMonth, endDay] = weekEnd.split('-')
    if (startYear !== endYear) return `${startDay}/${startMonth}/${startYear} - ${endDay}/${endMonth}/${endYear}`
    if (startMonth !== endMonth) return `${startDay}/${startMonth} - ${endDay}/${endMonth}/${endYear}`
    return `${startDay} - ${endDay}/${endMonth}/${endYear}`
}

const weekdayFormat = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', timeZone: 'UTC' })

/** "Thứ Bảy, 26/12" từ ngày dạng YYYY-MM-DD. */
export function formatWeekdayDate(date: string): string {
    return `${weekdayFormat.format(Date.parse(date))}, ${formatDayMonth(date)}`
}

/** Thứ trong tuần tính từ thứ Hai: thứ Hai là 0, Chủ nhật là 6. */
export function weekdayIndex(date: string): number {
    return (new Date(date).getUTCDay() + 6) % 7
}

export function formatDayMonth(date: string): string {
    const [, month, day] = date.split('-')
    return `${day}/${month}`
}

export function formatDayMonthYear(date: string): string {
    return date.split('-').reverse().join('/')
}

export function formatLocalDateTimeRange(startsAt: string, endsAt: string): string {
    return `${formatDayMonthYear(startsAt.slice(0, 10))} · ${formatLocalTimeRange(startsAt, endsAt)}`
}

export function formatLocalTimeRange(startsAt: string, endsAt: string): string {
    // The API sends the center's local time. Keep its wall time when formatting the range.
    const startDate = startsAt.slice(0, 10)
    const endDate = endsAt.slice(0, 10)
    const start = startsAt.slice(11, 16)
    const endTime = endsAt.slice(11, 16)
    const end = endDate === startDate ? endTime : `${formatDayMonthYear(endDate)} · ${endTime}`
    return `${start} – ${end}`
}

export function getSessionShift(startsAt: string): 'morning' | 'afternoon' | 'evening' {
    // The schedule API sends the center's wall time without a UTC offset.
    const hour = Number(startsAt.slice(11, 13))
    if (hour < 12) return 'morning'
    if (hour < 18) return 'afternoon'
    return 'evening'
}
