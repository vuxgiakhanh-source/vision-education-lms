import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type ExamSettingAction = 'room' | 'student' | 'force' | 'late' | 'cancel'
export type LateSubmission = {
    late_id: number
    student_id: number
    received_at: string
    reason: string | null
    decision: 'pending' | 'accepted' | 'rejected'
}
type ActionResult = { extended_attempts?: number | null }

export function examSettingsError(error: unknown) {
    const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
    if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') return detail.message
    return 'Chưa thực hiện được thay đổi. Vui lòng thử lại.'
}

export async function getLateExamSubmissions(examId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<LateSubmission[]>(`/teacher/exams/${examId}/late-submissions`, { signal })).data
}

export async function applyExamSetting(examId: number, action: ExamSettingAction, fields: {
    reason: string; minutes: number; target: number | null; accept: boolean
}) {
    const base = `/teacher/exams/${examId}`
    const { reason, target, minutes, accept } = fields
    switch (action) {
        case 'room':
            return (await authenticatedApi.post<ActionResult>(`${base}/extend`, { reason, minutes })).data
        case 'student':
            return (await authenticatedApi.post<ActionResult>(`${base}/attempts/${target}/extend`, { reason, minutes })).data
        case 'force':
            return (await authenticatedApi.post<ActionResult>(`${base}/attempts/${target}/force-submit`, { reason })).data
        case 'late':
            return (await authenticatedApi.post<ActionResult>(`${base}/late-submissions/${target}/decision`, { reason, accept })).data
        case 'cancel':
            return (await authenticatedApi.post<ActionResult>(`${base}/cancel`, { reason })).data
    }
}
