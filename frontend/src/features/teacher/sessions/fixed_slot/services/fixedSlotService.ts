import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { scheduleSaveTimeout, sessionTimeSnapshot } from '../../services/teacherSessionService'
import type { TeacherSessionRecord } from '../../types/teacherSessionTypes'
import type { TeachingShift } from '../../types/teacherSessionTypes'

/**
 * Chuyển mọi buổi cùng thứ, cùng giờ từ buổi này về sau. `weekday`: 0 là Chủ nhật.
 * `swapWithClassId`: cô đã đồng ý tráo, lớp đó nhận khung cũ từ cùng tuần.
 */
export async function changeFixedSlot(
    session: TeacherSessionRecord, weekday: number, shift: TeachingShift, swapWithClassId?: number,
): Promise<{ changed: number; swapped: number }> {
    const { data } = await authenticatedApi.put<{ changed_sessions: number; swapped_sessions: number }>(`/teacher/sessions/${session.id}/fixed-slot`, {
        expected_time: sessionTimeSnapshot(session),
        target_weekday: weekday,
        target_shift: shift,
        ...(swapWithClassId === undefined ? {} : { swap_with_class_id: swapWithClassId }),
    }, { timeout: scheduleSaveTimeout })
    return { changed: data.changed_sessions, swapped: data.swapped_sessions }
}
