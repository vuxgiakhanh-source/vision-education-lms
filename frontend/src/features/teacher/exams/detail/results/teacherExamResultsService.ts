import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import type { ExamReviewData, ExamScore } from '../../../../../components/exams/examPaperTypes'

export type TeacherExamResult = ExamScore & {
    is_current: boolean
    attempt_id: number
    attempt_no: number
    student_id: number
    full_name: string
    class_name: string | null
    date_of_birth: string | null
    submitted_at: string | null
}

export type TeacherExamResultReview = ExamReviewData & {
    attempt_no: number
    full_name: string
    submitted_at: string | null
    source_file_id: number | null
}

export async function getTeacherExamResults(examId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<TeacherExamResult[]>(`/teacher/exams/${examId}/results`, { signal })).data
}

export async function getTeacherExamResultReview(examId: number, attemptId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<TeacherExamResultReview>(
        `/teacher/exams/${examId}/attempts/${attemptId}/review`, { signal },
    )).data
}

