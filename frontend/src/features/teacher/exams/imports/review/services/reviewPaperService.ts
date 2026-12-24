import { isAxiosError } from 'axios'
import { examWorkspaceUrl, type DocxReviewBlock } from '../../../../../../components/exams/examSourceService'
import { authenticatedApi } from '../../../../../auth/session/authenticatedApi'
import type { PaperScoring } from '../../../scoring/services/paperScoringService'

export type AttachedExamPaper = { id: number; title: string; sourceFileId: number; missing: number; isWord?: boolean }

export type ReviewPaperQuestion = {
    number: number
    type: 'multiple_choice' | 'true_false' | 'short_answer'
    options?: string[]
    statements?: string[]
    page?: number
    top?: number
    answer: string | Record<string, boolean> | null
}

export type PaperAnswer = string | string[] | Record<string, boolean>

export type QuestionLevel = 'Nhận biết' | 'Thông hiểu' | 'Vận dụng' | 'Vận dụng cao'
export type QuestionClassification = { knowledge_id: string; type_id: string | null }

export type SavedReviewPaper = {
    question_levels?: Record<string, QuestionLevel>
    question_classification?: Record<string, QuestionClassification>
    paper_id: number
    version: number
    source_file_id: number | null
    title: string
    sections: {
        title: string
        questions: (Omit<ReviewPaperQuestion, 'answer'> & {
            id: string
            content?: { stem: DocxReviewBlock[]; options: Record<string, DocxReviewBlock[]>; edits: Record<string, string> } | null
        })[]
    }[]
    answers: Record<string, PaperAnswer>
    missing: string[]
}

export type ExamAnswers = SavedReviewPaper & {
    exam_id: number
    exam_title: string
    exam_scale: PaperScoring | null
    submitted: number
    released: boolean
    regraded: number
    changed_students: number
    kind: 'pdf' | 'structured'
}

export async function getExamAnswers(examId: number, signal?: AbortSignal) {
    return (await authenticatedApi.get<ExamAnswers>(`/teacher/exams/${examId}/answer-key`, { signal })).data
}

export async function getSavedReviewPaper(id: number | null, sourceFileId: number, signal: AbortSignal, paper?: ExamAnswers) {
    if (paper) {
        return paper.paper_id === id && paper.source_file_id === sourceFileId ? paper : null
    }
    if (id === null) return null
    const { data } = await authenticatedApi.get<SavedReviewPaper>(`/teacher/exams/papers/${id}`, { signal })
    return data.source_file_id === sourceFileId ? data : null
}

export type ReviewPaper = {
    question_levels?: Record<string, QuestionLevel>
    question_classification?: Record<string, QuestionClassification>
    title: string
    source_file_id: number
    sections: { title: string; questions: ReviewPaperQuestion[] }[]
}

export async function saveReviewPaper(paper: ReviewPaper, clientKey: string, scoring: PaperScoring, bankOnly = false) {
    const { data } = await authenticatedApi.post<{ paper_id: number; missing: string[] }>(
        `${examWorkspaceUrl()}/papers${bankOnly ? '/bank' : ''}`, { ...paper, client_key: clientKey, visibility: 'private', scoring },
    )
    return data
}

// Đề đã phát hành: chỉ gửi câu đổi đáp án. Máy chủ giữ bản cũ và chấm lại mọi bài đã nộp.
export function changedPublishedAnswers(paper: SavedReviewPaper, answers: Record<string, PaperAnswer | null>) {
    const changed: Record<string, PaperAnswer> = {}
    for (const question of paper.sections.flatMap(section => section.questions)) {
        if (!(question.id in answers)) continue
        const answer = answers[question.id]
        if (answer === null) throw new Error(`Câu ${question.number}: đề đã phát hành phải có đáp án.`)
        if (JSON.stringify(answer) !== JSON.stringify(paper.answers[question.id])) changed[question.id] = answer
    }
    return changed
}

export async function updatePublishedAnswers(paper: ExamAnswers, answers: Record<string, PaperAnswer>) {
    const { data } = await authenticatedApi.put<ExamAnswers>(
        `/teacher/exams/${paper.exam_id}/answer-key`, { version: paper.version, confirm_released: paper.released, answers },
    )
    return data
}

export async function getAttachedExamPaper(id: number, signal: AbortSignal): Promise<AttachedExamPaper | null> {
    const { data } = await authenticatedApi.get<{ title: string; kind: 'structured' | 'pdf'; source_file_id: number | null; missing: string[] }>(
        `/teacher/exams/papers/${id}`, { signal },
    )
    return data.source_file_id === null ? null : {
        id, title: data.title, sourceFileId: data.source_file_id, missing: data.missing.length, isWord: data.kind === 'structured',
    }
}

export function reviewPaperError(error: unknown, fallback = 'Chưa lưu được đề. Bấm Dùng đề này để thử lại.') {
    const detail = isAxiosError<{ detail?: unknown }>(error) ? error.response?.data?.detail : undefined
    // Lỗi kiểu dữ liệu từ FastAPI (422) trả về mảng chi tiết theo từng trường.
    if (Array.isArray(detail)) return 'Dữ liệu phiếu hoặc thang điểm chưa hợp lệ. Kiểm tra lại các ô đã nhập.'
    if (detail && typeof detail === 'object') {
        if ('problems' in detail && Array.isArray(detail.problems) && detail.problems.length) return detail.problems.join(' ')
        if ('message' in detail && typeof detail.message === 'string') return detail.message
    }
    return typeof detail === 'string' ? detail : fallback
}
