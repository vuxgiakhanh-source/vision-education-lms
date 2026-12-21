import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type TrueFalseRule = {
    mode: 'thpt' | 'equal'
}

export type PaperScoringSection = {
    points: string
    weights: Record<string, string>
    true_false?: TrueFalseRule | null
}

export type PaperScoring = { total: string; sections: PaperScoringSection[] }
type ScoringResponse = {
    version: number
    custom: boolean
    scoring: PaperScoring
    editable: boolean
    blocked_reason: string | null
    exam_count: number
}

export async function savePaperScoring(paperId: number, version: number, scoring: PaperScoring) {
    const { data } = await authenticatedApi.put<ScoringResponse>(`/teacher/exams/papers/${paperId}/scoring`, { version, scoring })
    return data
}

export async function getPaperScoring(paperId: number, signal?: AbortSignal) {
    const { data } = await authenticatedApi.get<ScoringResponse>(`/teacher/exams/papers/${paperId}/scoring`, { signal })
    return data
}
