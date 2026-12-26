import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { formatLocalTimeRange, getSessionShift } from '../../../../../lib/date'
import type { WeeklySchedule, WeeklyScheduleResponse, WeeklySessionResponse } from '../types/weeklyScheduleTypes'
import type { UpcomingSession } from '../../upcoming/services/upcomingScheduleService'
import type { PendingTemporaryTransfer } from '../../temporary_transfers/services/temporaryTransferService'

export async function getWeeklyScheduleResponse(selectedDate: string, signal: AbortSignal, weeks = 1): Promise<WeeklyScheduleResponse> {
    const { data } = await authenticatedApi.get<WeeklyScheduleResponse>('/schedule/weekly', {
        params: { week_start: selectedDate, ...(weeks > 1 ? { weeks } : {}) },
        signal,
    })
    return data
}

export const weeklyScheduleService = {
    async getOverview(selectedDate: string, signal: AbortSignal, includeSameLesson = false) {
        const { data: overview } = await authenticatedApi.get<{
            week: WeeklyScheduleResponse
            upcoming: UpcomingSession | null
            pending: PendingTemporaryTransfer[]
            same_lesson?: Record<number, WeeklySessionResponse[]>
        }>('/schedule/overview', {
            params: { week_start: selectedDate, include_same_lesson: includeSameLesson || undefined },
            signal,
        })
        const data = overview.week
        const mine = new Set(data.my_session_ids)
        const transferred = new Set(data.transferred_session_ids)

        const week: WeeklySchedule = {
            weekStart: data.week_start,
            sessions: data.sessions.map(session => ({
                id: session.id,
                sameLesson: overview.same_lesson?.[session.id],
                date: session.starts_at.slice(0, 10),
                time: formatLocalTimeRange(session.starts_at, session.ends_at).replace(' – ', '–'),
                shift: getSessionShift(session.starts_at),
                label: session.teaching_week == null ? undefined : `Buổi ${session.teaching_week}`,
                className: session.class_name,
                topic: session.topic.trim() || 'Buổi học',
                status: transferred.has(session.id) ? 'transferred' : mine.has(session.id) ? 'mine' : undefined,
            })),
        }
        return { week, upcoming: overview.upcoming, pending: overview.pending }
    }
}
