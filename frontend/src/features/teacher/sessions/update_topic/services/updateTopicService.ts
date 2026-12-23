import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { scheduleSaveTimeout } from '../../services/teacherSessionService'
import type { TeacherSessionRecord } from '../../types/teacherSessionTypes'

/** Lỗi đã dịch sang câu cho cô đọc; `reload` báo cần tải lại lịch trước khi sửa tiếp. */
export class TopicSaveError extends Error {
    constructor(message: string, readonly reload = false) {
        super(message)
    }
}

export async function updateTeacherSessionTopic(session: TeacherSessionRecord, topic: string): Promise<void> {
    try {
        await authenticatedApi.put(`/teacher/sessions/${session.id}/topic`, {
            topic,
            previous_topic: session.topic,
            expected_week: session.teachingWeek ?? null,
        }, { timeout: scheduleSaveTimeout })
    } catch (error) {
        if (isAxiosError<{ detail?: string | { code?: string; message?: string } }>(error)) {
            const detail = error.response?.data?.detail
            const status = error.response?.status
            if (status === 404) throw new TopicSaveError('Buổi học không còn trong lịch.', true)
            if (typeof detail === 'object' && detail?.message) throw new TopicSaveError(detail.message, detail.code === 'SESSION_TOPIC_CHANGED')
            if (status === 409 && typeof detail === 'string') throw new TopicSaveError(detail, true)
            if (status === 422) throw new TopicSaveError('Nội dung cần từ 1 đến 255 ký tự.')
        }
        throw new TopicSaveError('Chưa xác nhận được kết quả lưu. Vui lòng thử lại.')
    }
}
