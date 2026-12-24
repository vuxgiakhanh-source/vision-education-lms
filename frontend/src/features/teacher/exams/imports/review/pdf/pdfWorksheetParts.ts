import type { ReviewPaperQuestion, SavedReviewPaper } from '../services/reviewPaperService'
import { reviewPartScore, type ReviewPartScore } from '../reviewScoring'
import type { PdfReviewQuestion, PdfReviewResult } from '../../../../../../components/exams/examSourceService'
import { readPdfWorksheetQuestions, type WorksheetQuestionKind } from './components/TeacherPdfWorksheet'

type PdfLocation = Pick<PdfReviewQuestion, 'page' | 'top'>

/** Một phần trên phiếu trả lời PDF. `source` là vị trí câu đầu của phần trên đề gốc, nếu phần lấy từ bộ đọc. */
export type WorksheetPart = {
    id: number
    count: number
    kind?: WorksheetQuestionKind
    answers?: string[][]
    statementCounts?: Record<number, number>
    numbers?: number[]
    /** Số câu bộ đọc không thấy trên PDF, đã thêm vào phiếu để cô đối chiếu. */
    missing?: number[]
    source?: PdfLocation
}

export const emptyWorksheet: WorksheetPart[] = [{ id: 0, count: 0, kind: 'multiple_choice' }]

const MAX_PARTS = 20
const MAX_PART_QUESTIONS = 200
const MAX_QUESTIONS = 300

// Câu đứng ngay sau trong tệp (theo trang rồi vị trí), xét mọi phần và mọi đề, vì phần hoặc đề sau có thể bắt đầu
// ngay dưới câu cuối của phần trước.
export function nextQuestionPosition(sections: PdfReviewResult['sections'], question: PdfReviewQuestion) {
    let next: PdfReviewQuestion | undefined
    for (const item of sections.flatMap((section) => section.questions)) {
        const after = item.page > question.page || (item.page === question.page && item.top > question.top)
        const closer = !next || item.page < next.page || (item.page === next.page && item.top < next.top)
        if (after && closer) next = item
    }
    return next && { page: next.page, top: next.top }
}

// Bộ đọc có thể bỏ sót câu. Số tăng dần mà hụt ít (tối đa MAX_FILLED_GAP số liền nhau) thì thêm câu thiếu vào phiếu
// để phiếu khớp số in trên đề. Hụt nhiều hơn, số lặp hoặc giảm (đánh số lại) thì giữ nguyên để cô tự sửa.
const MAX_FILLED_GAP = 3

export function withMissingQuestions(detected: number[]) {
    const numbers: number[] = []
    const sources: (number | null)[] = []
    const missing: number[] = []
    detected.forEach((number, index) => {
        const previous = numbers.at(-1)
        if (previous !== undefined && number - previous > 1 && number - previous - 1 <= MAX_FILLED_GAP) {
            for (let gap = previous + 1; gap < number; gap += 1) {
                numbers.push(gap)
                sources.push(null)
                missing.push(gap)
            }
        }
        numbers.push(number)
        sources.push(index)
    })
    return { numbers, sources, missing }
}

export function canUseSuggestions(parts: WorksheetPart[]) {
    return parts.length > 0 && parts.length <= MAX_PARTS && parts.every(part => part.count <= MAX_PART_QUESTIONS)
        && parts.reduce((total, part) => total + part.count, 0) <= MAX_QUESTIONS
}

export function pdfPartScoreKey(part: WorksheetPart) {
    // Phần lấy từ đề gốc dùng chung điểm giữa hai tab và khi mở lại phiếu đã lưu.
    return part.source ? `${part.source.page}:${part.source.top}` : `worksheet:${part.id}`
}

export function pdfPartScore(part: WorksheetPart, saved?: ReviewPartScore) {
    return reviewPartScore(Array.from({ length: part.count }, (_, questionIndex) => ({
        type: part.kind ?? 'unknown',
        statementCount: part.statementCounts?.[questionIndex] ?? (part.answers?.[questionIndex]?.length || 4),
    })), saved)
}

/** Phiếu chỉ khôi phục được khi mỗi phần có câu và mọi câu trong phần cùng một loại. */
export function canRestoreWorksheet(paper: SavedReviewPaper) {
    return paper.sections.length > 0 && paper.sections.every(section => section.questions.length > 0
        && section.questions.every(question => question.type === section.questions[0].type))
}

/** Dựng lại các phần của phiếu từ đề đã lưu, kể cả đáp án. Đúng/Sai hiện lại thành chữ "Đúng"/"Sai". */
export function restoreWorksheetParts(paper: SavedReviewPaper): WorksheetPart[] {
    return paper.sections.map(({ questions }, index) => ({
        id: index + 1,
        count: questions.length,
        numbers: questions.map(question => question.number),
        kind: questions[0].type,
        source: questions[0].page != null && questions[0].top != null
            ? { page: questions[0].page, top: questions[0].top } : undefined,
        answers: questions.map(question => {
            const answer = paper.answers[question.id]
            if (question.type !== 'true_false') return Array.isArray(answer) ? answer.slice(0, 1)
                : typeof answer === 'string' ? [answer] : []
            const labels = question.statements ?? ['a', 'b', 'c', 'd']
            return labels.map(label => answer && typeof answer === 'object' && !Array.isArray(answer) && label in answer
                ? answer[label] ? 'Đúng' : 'Sai' : '')
        }),
    }))
}

/** Đọc phiếu trên form thành các phần của đề. Ném Error kèm lời nhắn cho cô khi phiếu chưa hợp lệ. */
export function readWorksheetSections(data: FormData, parts: WorksheetPart[]) {
    if (parts.length > MAX_PARTS) throw new Error(`Một đề có tối đa ${MAX_PARTS} phần.`)
    const sections: { title: string; questions: ReviewPaperQuestion[] }[] = []
    for (const [index, part] of parts.entries()) {
        const count = Number(data.get(`${part.id}:count`))
        if (!Number.isInteger(count) || count < 1 || count > MAX_PART_QUESTIONS) {
            throw new Error(`Phần ${index + 1}: Nhập số câu từ 1 đến ${MAX_PART_QUESTIONS} hoặc bỏ phần trống.`)
        }
        let questions: ReviewPaperQuestion[]
        try {
            questions = readPdfWorksheetQuestions(data, part.id, count, part.numbers)
        } catch (error) {
            if (!(error instanceof Error)) throw error
            throw new Error(`Phần ${index + 1} · ${error.message}`, { cause: error })
        }
        if (part.source) questions[0] = { ...questions[0], ...part.source }
        sections.push({ title: `Phần ${index + 1}`, questions })
    }
    if (sections.reduce((total, section) => total + section.questions.length, 0) > MAX_QUESTIONS) {
        throw new Error(`Một đề có tối đa ${MAX_QUESTIONS} câu.`)
    }
    return sections
}
