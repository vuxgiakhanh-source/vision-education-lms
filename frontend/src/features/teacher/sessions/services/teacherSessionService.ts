import type { TeacherSessionRecord, TeachingSessionResponse } from '../types/teacherSessionTypes'
import { formatLocalTimeRange } from '../../../../lib/date'
import { authenticatedApi } from '../../../auth/session/authenticatedApi'

/** Nội dung mặc định backend gán khi tạo lớp; nghĩa là cô chưa nhập nội dung buổi. */
export const UNSET_TOPIC = 'Chưa cập nhật nội dung'

export function teacherClassLabel(name: string, grade?: number) {
    return grade == null ? name : `${name} · Khối ${grade}`
}

export function toTeacherSessionRecord(session: TeachingSessionResponse): TeacherSessionRecord {
    return {
        id: session.id,
        duty: session.duty,
        className: session.class_name,
        grade: session.grade,
        topic: session.topic.trim() || 'Buổi học',
        teachingWeek: session.teaching_week ?? undefined,
        date: session.starts_at.slice(0, 10),
        startsAt: session.starts_at,
        endsAt: session.ends_at,
        timeRange: formatLocalTimeRange(session.starts_at, session.ends_at),
    }
}

export async function getTeacherSession(id: number, signal: AbortSignal): Promise<TeacherSessionRecord> {
    const { data } = await authenticatedApi.get<TeachingSessionResponse & { class_id: number }>(`/teacher/sessions/${id}`, { signal })
    return { ...toTeacherSessionRecord(data), classId: data.class_id }
}

export const scheduleSaveTimeout = 15_000

/** Lịch lấy từ API điểm danh có đuôi +07:00, còn API điều chỉnh lịch chỉ nhận giờ trung tâm không kèm múi giờ. */
export function sessionTimeSnapshot(session: TeacherSessionRecord) {
    return { starts_at: session.startsAt.slice(0, 19), ends_at: session.endsAt.slice(0, 19) }
}
