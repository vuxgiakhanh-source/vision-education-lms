import type { IntegrityCounters } from '../integrity/integrityTracker'

export type StudentExam = {
    exam_id: number
    title: string
    opens_at: string
    closes_at: string
    duration_minutes: number
    state: 'upcoming' | 'open' | 'in_progress' | 'submitted' | 'closed'
    receipt_code: string | null
}

export type StudentAnswer = string | Record<string, boolean>
export type StudentAnswers = Record<string, StudentAnswer>

export type { ExamQuestionBlock as StudentQuestionBlock } from '../../../../../components/exams/examPaperTypes'
import type { ExamQuestionBlock as StudentQuestionBlock } from '../../../../../components/exams/examPaperTypes'
export type StudentQuestion = {
    id: string
    number: number
    type: 'multiple_choice' | 'true_false' | 'short_answer'
    options?: string[] | null
    option_labels?: Record<string, string> | null
    statements?: string[] | null
    page?: number | null
    content?: { stem: StudentQuestionBlock[]; options: Record<string, StudentQuestionBlock[]>; edits: Record<string, string> } | null
}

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

type StudentPaper = { kind: 'pdf' | 'structured'; title: string; has_file: boolean; sections: { title: string; questions: StudentQuestion[] }[] }
export type StartedExam = AttemptState & { paper: StudentPaper }
export type ExamScore = { score: string | number | null; max_score: string | number | null }
export type StudentExamReviewData = ExamScore & {
    paper: StudentPaper
    receipt_code: string | null
    answers: StudentAnswers
    correct_answers?: Record<string, StudentAnswer | string[]>
    short_answer_matches?: Record<string, boolean>
}
