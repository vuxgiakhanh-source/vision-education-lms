import type { PublishedExam } from '../services/publishedExamService'

export type ExamRow = {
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
