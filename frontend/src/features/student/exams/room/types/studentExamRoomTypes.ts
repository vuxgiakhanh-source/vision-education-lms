import type { ExamAnswer, ExamAnswers, ExamPaper, ExamQuestion, ExamReviewData } from '../../../../../components/exams/examPaperTypes'
import type { IntegrityCounters } from '../integrity/integrityTracker'

export type StudentExam = {
    exam_id: number
    attempt_id: number | null
    title: string
    opens_at: string
    closes_at: string
    duration_minutes: number
    state: 'upcoming' | 'open' | 'in_progress' | 'submitted' | 'closed'
    receipt_code: string | null
}

export type StudentAnswer = ExamAnswer
export type StudentAnswers = ExamAnswers
export type AttemptTiming = { deadline_at: string; server_now: string; attempt_token: string | null }

export type StudentQuestion = ExamQuestion

export type AttemptState = {
    attempt_id: number
    attempt_token: string
    integrity?: IntegrityCounters
    status: string
    started_at?: string
    deadline_at: string
    server_now: string
    answers: StudentAnswers
    answers_version: number
    write_epoch: number | null
    takeover_required: boolean
    receipt_code: string | null
}

export type StartedExam = AttemptState & { paper: ExamPaper }
export type StudentExamReviewData = ExamReviewData & { receipt_code: string | null }
