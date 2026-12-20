import type { PublishedExam } from '../services/publishedExamService'

import type { ExamKind } from '../../../../../components/exams/examKind'

export type ExamRow = {
    kind?: ExamKind
    id: number
    title: string
    audience: string
    classIds?: number[]
    groups: string[]
    date: string
    time: string
    durationMinutes: number
    state: PublishedExam['state']
    submitted: number
    total: number
}
