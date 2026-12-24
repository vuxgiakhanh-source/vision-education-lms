import { scoreFormat } from '../../../../../lib/score'
import type { PaperScoring, PaperScoringSection, TrueFalseRule } from '../../scoring/services/paperScoringService'
import type { PdfQuestionKind } from '../../../../../components/exams/examSourceService'

export type ReviewPartScore = {
    points: string
    mode: TrueFalseRule['mode']
}

export type ReviewPartScoring = { score: ReviewPartScore; questionCount: number; trueFalse: boolean }

// Điểm phần gợi ý ban đầu theo thang mặc định của bộ chấm (DEFAULT_SCORING, backend domain/grading.py).
const legacyTrueFalseMaximum = [0, 10, 25, 50, 100]

export function partPointsInCents(value: string) {
    if (!/^\d+(?:[,.]\d{0,2})?$/.test(value)) return null
    const [whole, fraction = ''] = value.replace(',', '.').split('.')
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
    return cents <= 100_000 ? cents : null
}

export function reviewPartScore(questions: { type: PdfQuestionKind; statementCount?: number }[], saved?: ReviewPartScore): ReviewPartScoring {
    const defaultCents = questions.reduce((sum, { type, statementCount = 4 }) => {
        if (type === 'multiple_choice') return sum + 25
        if (type === 'short_answer') return sum + 50
        if (type === 'true_false') return sum + (legacyTrueFalseMaximum[statementCount] ?? 0)
        return sum
    }, 0)
    const score = saved ?? { points: scoreFormat.format(defaultCents / 100), mode: 'thpt' as const }
    return { score, questionCount: questions.length, trueFalse: questions.some(({ type }) => type === 'true_false') }
}

// Chỉ lấy điểm phần và cách chấm: lưu lại thì trọng số/bậc thang cũ của thang đã lưu đổi theo quy tắc mới.
export function restoreReviewPartScore(section: PaperScoringSection): ReviewPartScore {
    return { points: section.points.replace('.', ','), mode: section.true_false?.mode ?? 'thpt' }
}

// Tổng điểm đề để hiển thị; null khi còn phần nhập điểm chưa hợp lệ.
export function reviewTotalPoints(parts: ReviewPartScoring[]) {
    let total = 0
    for (const { score } of parts) {
        const cents = partPointsInCents(score.points)
        if (cents === null) return null
        total += cents
    }
    return scoreFormat.format(total / 100)
}

// Mọi câu trong phần có trọng số bằng nhau. Bậc thang THPT cho câu 4 ý cố định ở backend.
export function buildReviewScoring(parts: ReviewPartScoring[]): PaperScoring {
    let total = 0
    const sections = parts.map(({ score, questionCount, trueFalse }, index): PaperScoringSection => {
        const cents = partPointsInCents(score.points)
        if (cents === null) throw new Error(`Phần ${index + 1}: nhập điểm từ 0 đến 1000 với tối đa 2 chữ số thập phân.`)
        total += cents
        const section: PaperScoringSection = {
            points: String(cents / 100),
            weights: Object.fromEntries(Array.from({ length: questionCount }, (_, question) => [`${index + 1}.${question + 1}`, '1'])),
        }
        return trueFalse ? { ...section, true_false: { mode: score.mode } } : section
    })
    if (total <= 0 || total > 100_000) throw new Error('Tổng điểm đề phải lớn hơn 0 và tối đa 1000.')
    return { total: String(total / 100), sections }
}
