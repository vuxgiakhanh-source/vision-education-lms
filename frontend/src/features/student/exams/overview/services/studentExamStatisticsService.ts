import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type ExamScore = {
    attempt_id: number
    title: string
    submitted_at: string
    score: number | string | null
    max_score: number | string | null
}

export function getExamScores(signal: AbortSignal) {
    return authenticatedApi.get<ExamScore[]>('/student/exams/scores', { signal })
}
