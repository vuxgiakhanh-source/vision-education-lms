import { isAxiosError } from 'axios'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type AttachedExamPaper = { id: number; title: string; sourceFileId: number; missing: number }

export type ReviewPaperQuestion = {
    number: number
    type: 'multiple_choice' | 'true_false' | 'short_answer'
    options?: string[]
    statements?: string[]
    answer: string | Record<string, boolean> | null
}

type ReviewPaper = {
    title: string
    source_file_id: number
    sections: { title: string; questions: ReviewPaperQuestion[] }[]
}

export async function saveReviewPaper(paper: ReviewPaper, clientKey: string) {
    const { data } = await authenticatedApi.post<{ paper_id: number; missing: string[] }>(
        '/teacher/exams/papers', { ...paper, client_key: clientKey, visibility: 'private' },
    )
    return data
}

export async function getAttachedExamPaper(id: number, signal: AbortSignal): Promise<AttachedExamPaper | null> {
    const { data } = await authenticatedApi.get<{ title: string; source_file_id: number | null; missing: string[] }>(
        `/teacher/exams/papers/${id}`, { signal },
    )
    return data.source_file_id === null ? null : {
        id, title: data.title, sourceFileId: data.source_file_id, missing: data.missing.length,
    }
}

export function reviewPaperError(error: unknown) {
    const detail = isAxiosError<{ detail?: unknown }>(error) ? error.response?.data?.detail : undefined
    return typeof detail === 'string' ? detail : 'Chưa lưu được đề. Bấm Dùng đề này để thử lại.'
}
