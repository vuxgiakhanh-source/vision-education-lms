import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type PaperCategories = { version: number; names: string[] }

export async function loadCategories(signal?: AbortSignal) {
    return (await authenticatedApi.get<PaperCategories>('/teacher/exam-bank/categories', { signal })).data
}

export async function editCategory(version: number, previous: string | null, name: string | null) {
    return (await authenticatedApi.put<PaperCategories>('/teacher/exam-bank/categories', { version, previous, name })).data
}

export type BankLabels = { grade: number; category: string }
export type ExamBankChoice = { paper_id: number; title: string; labels?: BankLabels | null }

export async function classifyPaper(paper: ExamBankChoice, labels: BankLabels | null) {
    const { data } = await authenticatedApi.put<ExamBankChoice>('/teacher/exam-bank/papers/' + paper.paper_id + '/labels', {
        previous: paper.labels ?? null, labels,
    })
    return data
}

export async function renamePaper(paperId: number, previous: string, title: string) {
    return (await authenticatedApi.put<ExamBankChoice>('/teacher/exam-bank/papers/' + paperId + '/title', { previous, title })).data
}

/** Ẩn đề khỏi Kho và Tự luyện chung; kỳ thi và bài tập đã giao vẫn dùng đề. */
export async function hidePaper(paperId: number) {
    await authenticatedApi.put('/teacher/exam-bank/papers/' + paperId + '/visibility', { hidden: true })
}

export function practiceDefaults(labels?: BankLabels | null) {
    return {
        practice_grade: labels?.grade ?? null,
        practice_tags: labels ? [labels.category] : null,
    }
}

export async function listExamBankChoices(signal?: AbortSignal): Promise<ExamBankChoice[]> {
    const { data } = await authenticatedApi.get<ExamBankChoice[]>('/teacher/exam-bank/papers', { signal })
    return data
}

export type BankPaper = ExamBankChoice & {
    uses: ('exam' | 'homework' | 'practice')[]
    source_kind: string | null
    draft: boolean
    practiced: boolean
    created_at: string
    question_count: number
}

export async function loadLibrary(signal: AbortSignal) {
    return (await authenticatedApi.get<BankPaper[]>('/teacher/exam-bank/library', { signal })).data
}

export async function previewBankPaper(paperId: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<import('../../imports/review/services/reviewPaperService').SavedReviewPaper & { kind: string }>(
        '/teacher/exams/papers/' + paperId, { signal },
    )
    if (data.kind !== 'pdf' || !data.source_file_id) return { data, pdf: null }
    const { getExamSource, getExamSourceFile } = await import('../../../../../components/exams/examSourceService')
    const source = await getExamSource(data.source_file_id, signal)
    const file = await getExamSourceFile(source, signal)
    return { data, pdf: file.slice(0, file.size, 'application/pdf') }
}
