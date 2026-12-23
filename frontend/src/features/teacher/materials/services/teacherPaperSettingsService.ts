import { authenticatedApi } from '../../../auth/session/authenticatedApi'
import type { QuestionClassification, PaperAnswer, SavedReviewPaper } from '../../exams/imports/review/services/reviewPaperService'

export type PaperDetails = SavedReviewPaper & { status: 'draft' | 'locked' }
export type PaperTopics = {
    topics: Record<string, string>
    practice: { grade: number | null; difficulties: Record<string, string> }
}

const paperUrl = (id: number) => '/teacher/exams/papers/' + id

export async function getPaperDetails(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<PaperDetails>(paperUrl(id), { signal })).data
}

export async function savePaperAnswers(id: number, version: number, answers: Record<string, PaperAnswer | null>) {
    return (
        await authenticatedApi.put<PaperDetails & { regraded: number }>(paperUrl(id) + '/answers', {
            version,
            scope: 'bank',
            answers,
        })
    ).data
}

export async function getPaperTopics(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<PaperTopics>(paperUrl(id) + '/topics', { signal })).data
}

export async function savePaperTopics(id: number, previous: PaperTopics, next: PaperTopics,
    changes?: Record<string, QuestionClassification | null>, previousTags?: Record<string, QuestionClassification>) {
    await authenticatedApi.put(paperUrl(id) + '/topics', {
        classification_changes: changes,
        previous_classification: previousTags,
        topics: next.topics,
        practice: next.practice,
        previous_topics: previous.topics,
        previous_practice: previous.practice,
    })
}
