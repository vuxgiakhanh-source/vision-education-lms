import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { scheduleSaveTimeout, sessionTimeSnapshot } from '../../services/teacherSessionService'
import type { TeacherSessionRecord } from '../../types/teacherSessionTypes'
import type { TeachingShift } from '../../types/teacherSessionTypes'

/** Chuyển mọi buổi cùng thứ, cùng giờ từ buổi này về sau. `weekday`: 0 là Chủ nhật. Trả về số buổi đã đổi. */
export async function changeFixedSlot(session: TeacherSessionRecord, weekday: number, shift: TeachingShift): Promise<number> {
    const { data } = await authenticatedApi.put<{ changed_sessions: number }>(`/teacher/sessions/${session.id}/fixed-slot`, {
        expected_time: sessionTimeSnapshot(session),
        target_weekday: weekday,
        target_shift: shift,
    }, { timeout: scheduleSaveTimeout })
    return data.changed_sessions
}
