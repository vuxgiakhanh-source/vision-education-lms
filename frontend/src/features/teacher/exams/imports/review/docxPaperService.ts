import type { DocxReviewQuestion, PdfQuestionKind } from '../sourceFileService'

export type DocxQuestionKind = Exclude<PdfQuestionKind, 'unknown'>
export type DocxDraft = {
    answers: Record<string, string>
    edits: Record<string, string>
    checked: boolean
    kind?: DocxQuestionKind
}

export function docxQuestionOptions(question: DocxReviewQuestion, kind: PdfQuestionKind) {
    const labels = kind === 'multiple_choice' ? 'ABCDEF' : kind === 'true_false' ? 'abcd' : ''
    return Object.entries(question.options).filter(([label]) => label.length === 1 && labels.includes(label))
}

export function buildDocxPaperQuestion(question: DocxReviewQuestion, draft: DocxDraft) {
    const type = draft.kind ?? question.kind
    if (type === 'unknown') throw new Error('Chọn loại câu hỏi trước khi dùng đề.')

    const options = docxQuestionOptions(question, type)
    const labels = options.map(([label]) => label)
    const content = {
        stem: question.stem,
        options: Object.fromEntries(options),
        edits: draft.edits,
    }
    const item = { number: question.number, type, content }
    if (type === 'multiple_choice') {
        if (labels.length < 2) throw new Error('Cần ít nhất hai phương án trắc nghiệm từ tệp Word.')
        return { ...item, options: labels, answer: draft.answers.choice || null }
    }
    if (type === 'true_false') {
        if (!labels.length) throw new Error('Cần ít nhất một ý đúng/sai từ tệp Word.')
        const answered = labels.filter((label) => draft.answers[label])
        if (answered.length > 0 && answered.length !== labels.length) {
            throw new Error('Điền đủ các ý đúng/sai hoặc để trống toàn bộ câu.')
        }
        return {
            ...item, statements: labels,
            answer: answered.length ? Object.fromEntries(labels.map((label) => [label, draft.answers[label] === 'Đúng'])) : null,
        }
    }
    const answer = draft.answers.short?.trim() || null
    if (answer && answer.length > 50) throw new Error('Đáp án trả lời ngắn tối đa 50 ký tự.')
    return { ...item, answer }
}

