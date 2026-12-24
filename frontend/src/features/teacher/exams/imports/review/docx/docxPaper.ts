// Chuyển đổi thuần giữa kết quả đọc Word, đáp án nháp của cô và đề đã lưu. Không gọi API.
import { questionEditWithMissingTokens, rebaseQuestionEdit } from '../../../../../../components/exams/ExamQuestionText'
import type { PaperAnswer, SavedReviewPaper } from '../services/reviewPaperService'
import { reviewPartScore, type ReviewPartScore } from '../reviewScoring'
import type { DocxReviewQuestion, DocxReviewResult, PdfQuestionKind } from '../../../../../../components/exams/examSourceService'

export type DocxQuestionKind = Exclude<PdfQuestionKind, 'unknown'>
export type DocxDraft = {
    answers: Record<string, string>
    edits: Record<string, string>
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

export const emptyDraft: DocxDraft = { answers: {}, edits: {} }

export function docxPartScore(questions: DocxReviewQuestion[], index: number, drafts: Record<string, DocxDraft>, saved?: ReviewPartScore) {
    return reviewPartScore(questions.map((question, questionIndex) => {
        const type = drafts[`${index}:${questionIndex}`]?.kind ?? question.kind
        return { type, statementCount: type === 'true_false' ? docxQuestionOptions(question, type).length : undefined }
    }), saved)
}

/** Đề đã phát hành không đọc lại tệp Word: dựng nội dung duyệt từ chính đề đã lưu. */
export function publishedDocxReview(paper: SavedReviewPaper): DocxReviewResult {
    const exam = Number(paper.title.match(/ · Đề (\d+)$/)?.[1] ?? 1)
    return {
        flags: [],
        sections: paper.sections.map(section => ({
            title: section.title,
            exam,
            questions: section.questions.map(question => {
                const labels = question.type === 'multiple_choice' ? question.options ?? ['A', 'B', 'C', 'D']
                    : question.type === 'true_false' ? question.statements ?? ['a', 'b', 'c', 'd'] : []
                return {
                    number: question.number,
                    kind: question.type,
                    stem: question.content?.stem ?? [],
                    options: Object.fromEntries(labels.map(label => [label, question.content?.options?.[label] ?? []])),
                    answer: { status: 'missing', value: null },
                    flags: [],
                }
            }),
        })),
    }
}

/** Nội dung cô đã sửa của một câu, chuyển sang các khối của lần đọc tệp hiện tại (lưu lại đề sẽ lưu các khối này).
 * Bản sửa cũ được thêm mốc cho hình/công thức dạng ảnh đang hiện ở cuối, trước khi đối chiếu, để công thức mà lần đọc
 * mới đã có LaTeX không biến mất khỏi câu. Trả về số câu có mốc phải bỏ vì khối không còn trong lần đọc mới. */
function restoreDocxEdits(saved: SavedReviewPaper['sections'][number]['questions'][number], fresh: DocxReviewQuestion) {
    const edits: Record<string, string> = {}
    let dropped = false
    for (const [key, edit] of Object.entries(saved.content?.edits ?? {})) {
        const savedBlocks = key === 'stem' ? saved.content?.stem : saved.content?.options?.[key]
        const freshBlocks = key === 'stem' ? fresh.stem : fresh.options[key]
        if (!savedBlocks || !freshBlocks) {
            edits[key] = edit
            continue
        }
        const rebased = rebaseQuestionEdit(questionEditWithMissingTokens(edit, savedBlocks), savedBlocks, freshBlocks)
        edits[key] = rebased.edit
        dropped ||= rebased.dropped.length > 0
    }
    return { edits, dropped }
}

/** Ghép đề đã lưu vào kết quả đọc Word. Trả null khi số phần, tên phần hoặc số câu không còn khớp.
 * `droppedAssets`: số câu có hình, bảng hoặc công thức trong nội dung đã sửa mà lần đọc tệp hiện tại không còn. */
export function restoreDocxReview(review: DocxReviewResult, paper: SavedReviewPaper, published: boolean) {
    const parts = review.sections.filter(section => section.questions.length)
    const exam = Number(paper.title.match(/ · Đề (\d+)$/)?.[1] ?? 1)
    const matching = parts.flatMap((section, index) => (section.exam ?? 1) === exam ? [{ section, index }] : [])
    if (!matching.length || matching.length !== paper.sections.length) return null

    const drafts: Record<string, DocxDraft> = {}
    const droppedAssets: number[] = []
    for (const [sectionIndex, { section, index }] of matching.entries()) {
        const saved = paper.sections[sectionIndex]
        if (saved.title !== section.title || saved.questions.length !== section.questions.length) return null
        for (const [questionIndex, question] of saved.questions.entries()) {
            if (question.number !== section.questions[questionIndex].number) return null
            const answer = paper.answers[question.id]
            const answers: Record<string, string> = {}
            if (typeof answer === 'string') answers[question.type === 'short_answer' ? 'short' : 'choice'] = answer
            else if (Array.isArray(answer)) answers.short = published ? answer.join(' / ') : answer[0] ?? ''
            else if (answer) {
                for (const [label, value] of Object.entries(answer)) answers[label] = value ? 'Đúng' : 'Sai'
            }
            const { edits, dropped } = restoreDocxEdits(question, section.questions[questionIndex])
            if (dropped) droppedAssets.push(question.number)
            drafts[index + ':' + questionIndex] = { answers, edits, kind: question.type }
        }
    }
    return { drafts, exam, partIndexes: matching.map(({ index }) => index), droppedAssets }
}

// Đáp án hiện trên màn của đề đã phát hành, theo mã câu đã lưu. Ô trả lời ngắn ghép nhiều đáp án bằng " / ".
export function publishedDocxAnswers(paper: SavedReviewPaper, drafts: Record<string, DocxDraft>) {
    return Object.fromEntries(paper.sections.flatMap((section, sectionIndex) => section.questions.map((question, index)
        : [string, PaperAnswer | null] => {
        const answers = drafts[`${sectionIndex}:${index}`]?.answers ?? {}
        if (question.type === 'multiple_choice') return [question.id, answers.choice || null]
        if (question.type === 'true_false') {
            const labels = question.statements ?? ['a', 'b', 'c', 'd']
            return [question.id, labels.every(label => answers[label])
                ? Object.fromEntries(labels.map(label => [label, answers[label] === 'Đúng'])) : null]
        }
        const values = (answers.short ?? '').split(' / ').map(value => value.trim()).filter(Boolean)
        return [question.id, values.length > 1 ? values : values[0] ?? null]
    })))
}

export function hasCompleteDocxAnswer(question: DocxReviewQuestion, draft?: DocxDraft) {
    if (!draft) return false
    const kind = draft.kind ?? question.kind
    if (kind === 'multiple_choice') return Boolean(draft.answers.choice)
    if (kind === 'short_answer') return Boolean(draft.answers.short?.trim())
    if (kind === 'true_false') {
        const options = docxQuestionOptions(question, kind)
        return options.length > 0 && options.every(([option]) => Boolean(draft.answers[option]))
    }
    return false
}

/**
 * Đáp án bộ đọc tìm được trong tệp (dấu đánh dấu, lời giải) đổi thành bản nháp để tự điền vào phiếu.
 * Chỉ lấy trạng thái `suggested`; mâu thuẫn hoặc không khớp phương án của câu thì để trống cho cô chọn.
 */
export function suggestedDocxDraft(question: DocxReviewQuestion): DocxDraft | null {
    const { status, value } = question.answer
    if (status !== 'suggested' || value === null) return null
    const labels = docxQuestionOptions(question, question.kind).map(([label]) => label)
    if (question.kind === 'multiple_choice') {
        return typeof value === 'string' && labels.includes(value) ? { answers: { choice: value }, edits: {} } : null
    }
    if (question.kind === 'true_false') {
        if (typeof value === 'string' || !labels.length || !labels.every(label => typeof value[label] === 'boolean')) return null
        return { answers: Object.fromEntries(labels.map(label => [label, value[label] ? 'Đúng' : 'Sai'])), edits: {} }
    }
    if (question.kind === 'short_answer' && typeof value === 'string' && value.trim() && value.trim().length <= 50) {
        return { answers: { short: value.trim() }, edits: {} }
    }
    return null
}

/** Bản nháp tự điền cho mọi câu có gợi ý, khóa `phần:câu` theo danh sách phần có câu hỏi. */
export function suggestedDocxDrafts(review: DocxReviewResult) {
    const drafts: Record<string, DocxDraft> = {}
    review.sections.filter(section => section.questions.length).forEach((section, index) => {
        section.questions.forEach((question, questionIndex) => {
            const draft = suggestedDocxDraft(question)
            if (draft) drafts[`${index}:${questionIndex}`] = draft
        })
    })
    return drafts
}
