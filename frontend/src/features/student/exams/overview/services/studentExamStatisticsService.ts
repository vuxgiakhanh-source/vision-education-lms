import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { readStudentLive } from '../../../studentLiveReads'

export type ExamScore = {
    attempt_id: number
    title: string
    submitted_at: string
    score: number | string | null
    max_score: number | string | null
}

export type ExamTopic = { name: string; correct: number; total: number; submitted_at: string }
export type ExamStatistics = { scores: ExamScore[]; topics: ExamTopic[] }

export function getExamScores(signal: AbortSignal) {
    return authenticatedApi.get<ExamScore[]>('/student/exams/scores', { signal })
}

export function getExamStatistics(signal: AbortSignal) {
    return readStudentLive('statistics', () => authenticatedApi.get<ExamStatistics>(
        '/student/exams/statistics', { signal },
    ).then(({ data }) => data), signal)
}
