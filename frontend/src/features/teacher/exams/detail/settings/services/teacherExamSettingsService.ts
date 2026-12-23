import { isAxiosError } from 'axios'
import type { ScheduleChange } from '../schemas/examSchedule'
import { authenticatedApi } from '../../../../../auth/session/authenticatedApi'

export type ExamSettingAction = 'room' | 'student' | 'cancel'
export type AddableStudent = {
    student_id: number
    full_name: string
    grade: number
    phone_last_four: string
}
type AddExamStudentResult = { student_id: number; full_name: string; added: boolean }
type ActionResult = { extended_attempts?: number | null }

export function examSettingsError(error: unknown) {
    const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
    if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') return detail.message
    return 'Chưa thực hiện được thay đổi. Vui lòng thử lại.'
}

export async function findAddableStudents(examId: number, query: string, signal: AbortSignal) {
    return (await authenticatedApi.get<AddableStudent[]>(`/teacher/exams/${examId}/addable-students`, {
        params: { q: query }, signal,
    })).data
}

export async function addExamStudent(examId: number, studentId: number, minutesAfterClose?: number) {
    return (await authenticatedApi.post<AddExamStudentResult>(`/teacher/exams/${examId}/students`, {
        student_id: studentId, minutes_after_close: minutesAfterClose,
    })).data
}

export async function grantExtraExamAttempt(
    examId: number, studentId: number, fields: { previousAttemptId: number; minutes: number },
) {
    await authenticatedApi.post(`/teacher/exams/${examId}/students/${studentId}/extra-attempt`, {
        previous_attempt_id: fields.previousAttemptId, minutes: fields.minutes,
    })
}

export async function updateExamInfo(examId: number, fields: { version: number; title: string; description: string | null }) {
    await authenticatedApi.put(`/teacher/exams/${examId}/info`, fields)
}

export async function changeHomeworkDeadline(examId: number, fields: { version: number; previous_close: string; closes_at: string }) {
    return (await authenticatedApi.put<ActionResult>(`/teacher/exams/${examId}/homework-deadline`, fields)).data
}

/** Gỡ học sinh giao nhầm; máy chủ từ chối nếu em đã bắt đầu làm bài. */
export async function removeExamStudent(examId: number, studentId: number) {
    await authenticatedApi.delete(`/teacher/exams/${examId}/students/${studentId}`)
}

export async function updateExamSchedule(examId: number, fields: ScheduleChange) {
    await authenticatedApi.put(`/teacher/exams/${examId}/schedule`, fields)
}

export async function releaseExamResults(examId: number) {
    await authenticatedApi.post(`/teacher/exams/${examId}/release-results`)
}

export async function scheduleExamResults(examId: number, visibleAt: string | null) {
    await authenticatedApi.put(`/teacher/exams/${examId}/results-publication-schedule`, { visible_at: visibleAt })
}

export async function applyExamSetting(examId: number, action: ExamSettingAction, fields: {
    reason: string; minutes: number; target: number | null
}) {
    const base = `/teacher/exams/${examId}`
    const { reason, target, minutes } = fields
    switch (action) {
        case 'room':
            return (await authenticatedApi.post<ActionResult>(`${base}/extend`, { reason, minutes })).data
        case 'student':
            return (await authenticatedApi.post<ActionResult>(`${base}/attempts/${target}/extend`, { reason, minutes })).data
        case 'cancel':
            return (await authenticatedApi.post<ActionResult>(`${base}/cancel`, { reason })).data
    }
}
