import type { ExamScore } from '../types/studentExamRoomTypes'

export function formatExamScore(result: ExamScore) {
    if (result.score == null || result.max_score == null) return null
    const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })
    return `${number.format(Number(result.score))}/${number.format(Number(result.max_score))}`
}
