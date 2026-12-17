import { minutesBetweenCenterTimes, parseCenterDateTime } from '../../../../../../lib/date'
import type { ExamMonitorInfo } from '../../../overview/services/publishedExamService'

export type ScheduleChange = {
    version: number
    previous_close: string
    opens_at: string
    closes_at: string
    duration_minutes: number
}

// datetime-local only shows minutes. Keep seconds and offset on fields the teacher did not edit.
function preserveTime(input: string, original: string) {
    return input === original.slice(0, 16) ? original : input
}

export function scheduleChange(original: ExamMonitorInfo, start: string, end: string, minutes: string): ScheduleChange {
    return {
        version: original.version,
        previous_close: original.closes_at,
        opens_at: preserveTime(start, original.opens_at),
        closes_at: preserveTime(end, original.closes_at),
        duration_minutes: Number(minutes),
    }
}

export function scheduleIssue(change: ScheduleChange, current: ExamMonitorInfo, serverNow: string): string {
    if (change.version !== current.version || change.previous_close !== current.closes_at) {
        return 'Lịch thi đã thay đổi. Hãy đóng cửa sổ và mở lại.'
    }
    const start = parseCenterDateTime(change.opens_at)
    const end = parseCenterDateTime(change.closes_at)
    const now = parseCenterDateTime(serverNow)
    if (!Number.isFinite(start) || !Number.isFinite(end)) return 'Nhập đủ giờ mở và giờ đóng.'
    if (change.opens_at !== current.opens_at && start < Math.floor(now / 60000) * 60000) {
        return 'Giờ mở mới không được ở quá khứ.'
    }
    if (end <= Math.max(start, now)) return 'Giờ đóng phải sau giờ mở và sau thời điểm hiện tại.'
    if (!Number.isInteger(change.duration_minutes) || change.duration_minutes < 1) return 'Nhập số phút nguyên dương.'
    if (minutesBetweenCenterTimes(change.opens_at, change.closes_at) < change.duration_minutes) {
        return 'Khoảng mở phòng ngắn hơn thời gian làm bài.'
    }
    return ''
}
