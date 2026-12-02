import { scoreFormat } from '../../../../../lib/score'
import type { ExamScore } from '../types/studentExamRoomTypes'

export function formatExamScore(result: ExamScore) {
    if (result.score == null || result.max_score == null) return null
    return `${scoreFormat.format(Number(result.score))}/${scoreFormat.format(Number(result.max_score))}`
}
