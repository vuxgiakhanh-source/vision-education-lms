import { scoreFormat } from '../../../../../lib/score'
import type { PaperScoring, PaperScoringSection, TrueFalseRule } from '../../scoring/paperScoringService'
import type { PdfQuestionKind } from '../sourceFileService'

export type ReviewPartScore = {
    points: string
    weights?: string[]
    mode: TrueFalseRule['mode']
    ladders: Record<string, string[]>
    keepUnconfiguredLadders?: boolean
}

export type ReviewPartScoring = { score: ReviewPartScore; counts: number[]; weights: string[] }

// Quy đổi thang mặc định hiện có của bộ chấm thành tỷ lệ điểm tối đa của từng câu.
// Nguồn: DEFAULT_SCORING (backend domain/grading.py), quy đổi như suggest_scale (domain/scoring.py).
const defaultLadders: Record<string, string[]> = {
    1: ['0', '1'],
    2: ['0', '0.4', '1'],
    3: ['0', '0.2', '0.5', '1'],
}
const legacyTrueFalseMaximum = [0, 10, 25, 50, 100]

export function partPointsInCents(value: string) {
    if (!/^\d+(?:[,.]\d{0,2})?$/.test(value)) return null
    const [whole, fraction = ''] = value.replace(',', '.').split('.')
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
    return cents <= 100_000 ? cents : null
}

// Giữ trọng số của đề đã lưu. Câu chưa có trọng số dùng tỷ lệ điểm của thang cũ.
export function reviewPartScore(questions: { type: PdfQuestionKind; statementCount?: number }[], saved?: ReviewPartScore): ReviewPartScoring {
    const counts = new Set<number>()
    const defaultWeights = questions.map(({ type, statementCount = 4 }) => {
        if (type === 'multiple_choice') return 25
        if (type === 'short_answer') return 50
        if (type === 'true_false') {
            const count = statementCount
            if (count) counts.add(count)
            return legacyTrueFalseMaximum[count] ?? 0
        }
        return 0
    })
    const score = saved ?? {
        points: scoreFormat.format(defaultWeights.reduce((sum, value) => sum + value, 0) / 100),
        mode: 'thpt' as const,
        ladders: {},
    }
    const uniform = defaultWeights.every(value => value === defaultWeights[0])
    const weights = defaultWeights.map((value, index) => saved?.weights?.[index] ?? (uniform ? '1' : String((value || 100) / 100)))
    return { score, counts: [...counts].sort((a, b) => a - b), weights }
}

export function restoreReviewPartScore(section: PaperScoringSection): ReviewPartScore {
    return {
        points: section.points.replace('.', ','),
        weights: Object.entries(section.weights)
            .sort(([a], [b]) => Number(a.split('.')[1]) - Number(b.split('.')[1]))
            .map(([, weight]) => weight),
        mode: section.true_false?.mode ?? 'thpt',
        ladders: section.true_false?.ladders ?? {},
        keepUnconfiguredLadders: section.true_false?.mode === 'thpt',
    }
}

export function reviewScoreLadder(score: ReviewPartScore, count: number) {
    if (score.ladders[count]) return score.ladders[count]
    if (score.keepUnconfiguredLadders && count !== 4) {
        return Array.from({ length: count + 1 }, (_, right) => String(Number((right / count).toFixed(6))))
    }
    return defaultLadders[count]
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

export function buildReviewScoring(parts: ReviewPartScoring[]): PaperScoring {
    let total = 0
    const sections = parts.map(({ score, counts, weights }, index): PaperScoringSection => {
        const cents = partPointsInCents(score.points)
        if (cents === null) throw new Error(`Phần ${index + 1}: nhập điểm từ 0 đến 1000 với tối đa 2 chữ số thập phân.`)
        total += cents
        const section: PaperScoringSection = {
            points: String(cents / 100),
            weights: Object.fromEntries(weights.map((weight, questionIndex) => [`${index + 1}.${questionIndex + 1}`, weight])),
        }
        if (!counts.length) return section
        if (score.mode === 'equal') return { ...section, true_false: { mode: 'equal' } }

        // Đề đã lưu có thể chấm chia đều cho số ý chưa có bậc. Sửa phần khác không đổi mặc định đó.
        const configuredCounts = counts.filter(count => count !== 4 && (!score.keepUnconfiguredLadders || score.ladders[count]))
        const ladders = Object.fromEntries(configuredCounts.map((count) => {
            const ladder = reviewScoreLadder(score, count).map(ratio => ratio.replace(',', '.'))
            const valid = ladder.every((ratio, level) => /^\d+(?:\.\d{1,12}0*)?$/.test(ratio) && Number(ratio) >= 0 && Number(ratio) <= 1
                && (level === 0 || Number(ratio) >= Number(ladder[level - 1])))
            if (!valid || Number(ladder[0]) !== 0 || Number(ladder.at(-1)) !== 1) {
                throw new Error(`Phần ${index + 1}: các mức cho câu đúng/sai ${count} ý phải không giảm, bắt đầu từ 0 và kết thúc ở 1, tối đa 12 chữ số thập phân.`)
            }
            return [String(count), ladder]
        }))
        return { ...section, true_false: { mode: 'thpt', ladders } }
    })
    if (total <= 0 || total > 100_000) throw new Error('Tổng điểm đề phải lớn hơn 0 và tối đa 1000.')
    return { total: String(total / 100), sections }
}
