import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

import type { ExamKind } from '../../../../../components/exams/examKind'

export type PublishedExam = {
    kind?: ExamKind
    exam_id: number
    title: string
    state: 'upcoming' | 'open' | 'ended' | 'cancelled'
    opens_at: string
    closes_at: string
    duration_minutes: number
    participants: number
    submitted_students: number
    class_ids: number[]
    class_names: string[]
}

export async function listPublishedExams(signal: AbortSignal): Promise<PublishedExam[]> {
    const { data } = await authenticatedApi.get<PublishedExam[]>('/teacher/exams/published', { signal })
    return data
}

export type ExamMonitorStudent = {
    student_id: number
    full_name: string
    integrity: 'ok' | 'warning' | 'flagged'
    integrity_reasons: string[]
    answered: number
    state: 'not_started' | 'in_progress' | 'disconnected' | 'submitted' | 'auto_submitted'
    class_id: number | null
    class_name: string | null
    attempt_id: number | null
    deadline_at: string | null
    started_at: string | null
    submitted_at: string | null
    score: string | number | null
    max_score: string | number | null
}

export type ExamMonitorInfo = Pick<PublishedExam, 'title' | 'state' | 'opens_at' | 'closes_at' | 'class_names'> & {
    paper_id: number
    version: number
    duration_minutes: number
    description: string | null
    show_correct_answers: boolean
}

export type ExamMonitor = { exam: ExamMonitorInfo | null; students: ExamMonitorStudent[]; server_now: string }

export async function getExamMonitor(examId: number, signal: AbortSignal): Promise<ExamMonitor> {
    const { data } = await authenticatedApi.get<ExamMonitor>(
        `/teacher/exams/${examId}/monitor`, { signal },
    )
    return data
}
