import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type TrueFalseRule = {
    mode: 'thpt' | 'equal'
    ladders?: Record<string, string[]>
}

export type PaperScoringSection = {
    points: string
    weights: Record<string, string>
    true_false?: TrueFalseRule | null
}

export type PaperScoring = { total: string; sections: PaperScoringSection[] }
type ScoringResponse = { version: number; custom: boolean; scoring: PaperScoring }

export async function getPaperScoring(paperId: number, signal?: AbortSignal) {
    const { data } = await authenticatedApi.get<ScoringResponse>(`/teacher/exams/papers/${paperId}/scoring`, { signal })
    return data
}
