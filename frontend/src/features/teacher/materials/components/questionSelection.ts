import type { Question } from '../services/teacherQuestionService'

export const formats = { short_answer: 'Trả lời ngắn', multiple_choice: 'Trắc nghiệm', true_false: 'Đúng/Sai' } as const
export type QuestionFormat = keyof typeof formats

export function formatOf(question?: Question): QuestionFormat {
    if (!question?.options) return 'short_answer'
    return 'a' in question.options ? 'true_false' : 'multiple_choice'
}

export function answerText(question: Question) {
    if (formatOf(question) !== 'true_false') return question.answer || '—'
    return Array.from(question.answer, mark => mark === '1' ? 'Đ' : mark === '0' ? 'S' : '–').join(' ') || '—'
}
export const levels = ['Nhận biết', 'Thông hiểu', 'Vận dụng', 'Vận dụng cao']

export function randomQuestions(source: Question[], count: number) {
    const available = [...source]
    for (let index = 0; index < count; index++) {
        const swap = index + Math.floor(Math.random() * (available.length - index))
        const previous = available[index]
        available[index] = available[swap]
        available[swap] = previous
    }
    return available.slice(0, count).map(({ id, version }) => ({ id, version }))
}

export function answerIssue(question: Question) {
    const length = Array.from(question.answer.trim()).length
    if (!length) return 'Chưa có đáp án.'
    if (formatOf(question) === 'true_false' && question.answer.includes('-')) return 'Chưa chọn Đúng hoặc Sai cho đủ bốn ý.'
    if (formatOf(question) === 'short_answer' && length > 50) return 'Đáp án dài ' + length + ' ký tự.'
    return ''
}
