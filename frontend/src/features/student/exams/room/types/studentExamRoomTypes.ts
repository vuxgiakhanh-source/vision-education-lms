import type { ExamAnswer, ExamAnswers, ExamPaper, ExamQuestion, ExamReviewData } from '../../../../../components/exams/examPaperTypes'
import type { IntegrityCounters } from '../integrity/integrityTracker'

import type { ExamKind } from '../../../../../components/exams/examKind'

export type StudentExam = {
    next_change_ms?: number | null
    kind?: ExamKind
    homework_week?: number | null
    homework_grade?: number | null
    homework_due_at?: string | null
    homework_status?: 'pending' | 'due_soon' | 'overdue' | 'submitted' | 'finalizing' | null
    exam_id: number
    attempt_id: number | null
    title: string
    opens_at: string
    closes_at: string
    duration_minutes: number
    state: 'upcoming' | 'lobby' | 'open' | 'in_progress' | 'submitted' | 'closed'
    receipt_code: string | null
    /** Chỉ có ở phòng chờ: số giây tới giờ mở theo đồng hồ máy chủ. */
    opens_in_seconds?: number | null
}

export type LobbyState = { state: 'unavailable' } | {
    state: 'upcoming' | 'lobby' | 'open' | 'closed' | 'cancelled'
    opens_at: string
    closes_at: string
    duration_minutes: number
    server_now: string
}

export type StudentAnswer = ExamAnswer
export type StudentAnswers = ExamAnswers
export type AttemptTiming = { deadline_at: string; server_now: string; attempt_token: string | null; write_epoch?: number | null }
export type AttemptControl = { action: 'cancelled' | 'force_submitted'; receipt_code: string | null }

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
export type StudentExamReviewData = ExamReviewData & { receipt_code: string | null; pdf_size?: number; answers_enabled: boolean }
