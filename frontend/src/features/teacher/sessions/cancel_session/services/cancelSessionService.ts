import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { scheduleSaveTimeout, sessionTimeSnapshot } from '../../services/teacherSessionService'
import type { TeacherSessionRecord } from '../../types/teacherSessionTypes'

/** Trả về số học sinh lớp khác đã chuyển vào buổi này, nay quay về buổi gốc. */
export async function cancelTeacherSession(session: TeacherSessionRecord): Promise<number> {
    const { data } = await authenticatedApi.put<{ returned_students: number }>(`/teacher/sessions/${session.id}/cancel`, {
        expected_time: sessionTimeSnapshot(session),
    }, { timeout: scheduleSaveTimeout })
    return data.returned_students
}
