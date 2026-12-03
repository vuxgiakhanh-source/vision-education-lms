import { isAxiosError } from 'axios'
import type { DocxReviewBlock } from '../sourceFileService'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import type { PaperScoring } from '../../scoring/paperScoringService'

export type AttachedExamPaper = { id: number; title: string; sourceFileId: number; missing: number }

export type ReviewPaperQuestion = {
    number: number
    type: 'multiple_choice' | 'true_false' | 'short_answer'
    options?: string[]
    statements?: string[]
    page?: number
    top?: number
    answer: string | Record<string, boolean> | null
}

export type SavedReviewPaper = {
    paper_id: number
    source_file_id: number | null
    title: string
    sections: {
        title: string
        questions: (Omit<ReviewPaperQuestion, 'answer'> & {
            id: string
            content?: { stem: DocxReviewBlock[]; options: Record<string, DocxReviewBlock[]>; edits: Record<string, string> } | null
        })[]
    }[]
    answers: Record<string, string | string[] | Record<string, boolean>>
    missing: string[]
}

export async function getSavedReviewPaper(id: number | null, sourceFileId: number, signal: AbortSignal) {
    if (id === null) return null
    const { data } = await authenticatedApi.get<SavedReviewPaper>(`/teacher/exams/papers/${id}`, { signal })
    return data.source_file_id === sourceFileId ? data : null
}

type ReviewPaper = {
    title: string
    source_file_id: number
    sections: { title: string; questions: ReviewPaperQuestion[] }[]
}

export async function saveReviewPaper(paper: ReviewPaper, clientKey: string, scoring?: PaperScoring) {
    const { data } = await authenticatedApi.post<{ paper_id: number; missing: string[] }>(
        '/teacher/exams/papers', { ...paper, client_key: clientKey, visibility: 'private', scoring },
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
    // Lỗi kiểu dữ liệu từ FastAPI (422) trả về mảng chi tiết theo từng trường.
    if (Array.isArray(detail)) return 'Dữ liệu phiếu hoặc thang điểm chưa hợp lệ. Kiểm tra lại các ô đã nhập.'
    if (detail && typeof detail === 'object') {
        if ('problems' in detail && Array.isArray(detail.problems) && detail.problems.length) return detail.problems.join(' ')
        if ('message' in detail && typeof detail.message === 'string') return detail.message
    }
    return typeof detail === 'string' ? detail : 'Chưa lưu được đề. Bấm Dùng đề này để thử lại.'
}
