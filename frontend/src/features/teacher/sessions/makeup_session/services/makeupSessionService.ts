import { notifyScheduleChange } from '../../../schedule/services/scheduleChanges'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { scheduleSaveTimeout, toTeacherSessionRecord } from '../../services/teacherSessionService'
import type { TeacherSessionRecord } from '../../types/teacherSessionTypes'
import type { TeachingSlot } from '../../types/teacherSessionTypes'

type CancelledSessionResponse = { id: number; teaching_week: number; topic: string; starts_at: string; ends_at: string }

/** Các buổi đã nghỉ mà bài của tuần đó chưa có buổi bù. */
export async function getCancelledSessions(classId: number, className: string, signal: AbortSignal): Promise<TeacherSessionRecord[]> {
    const { data } = await authenticatedApi.get<CancelledSessionResponse[]>('/teacher/sessions/cancelled', { params: { class_id: classId }, signal })
    return data.map(session => toTeacherSessionRecord({ ...session, class_id: classId, class_name: className }))
}

/** Trả về giờ học thật của bài tuần đó; có thể khác khung đã chọn nếu phải xếp lại cho đúng thứ tự bài. */
export async function addMakeupSession(cancelledId: number, target: TeachingSlot) {
    const { data } = await authenticatedApi.post<{ session_id: number; starts_at: string; ends_at: string }>(
        `/teacher/sessions/${cancelledId}/makeup`,
        { target_date: target.date, target_shift: target.shift },
        { timeout: scheduleSaveTimeout },
    )
    notifyScheduleChange()
    return data
}
