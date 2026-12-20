import type { ExamAnswer, ExamAnswers, ExamPaper, ExamQuestion } from '../../../../components/exams/examPaperTypes'

export type StudentPracticePaper = {
    owner?: 'student'
    chapters?: string[]
    id: number
    title: string
    kind: 'pdf' | 'structured'
    question_count: number
    duration_minutes: number | null
    status: 'unattempted' | 'in-progress' | 'attempted'
}

export type PracticeHistoryItem = {
    attempt_id: number
    paper_id: number
    paper_title: string
    submitted_at: string
    available: boolean
    days_ago: number
    seconds: number
    correct: number
    checked: number
    practiced: number
    question_count: number
}

export type StudentPracticePapers = {
    grade: number | null
    papers: StudentPracticePaper[]
}

export type PracticeQuestionStatus = 'correct' | 'partial' | 'wrong' | 'blank'

export type PracticeResult = {
    correct_count: number
    question_count: number
    statement_right: number
    statement_total: number
    /** right/total chỉ có ở câu đúng/sai: số ý đúng trên số ý. */
    questions: Record<string, { status: PracticeQuestionStatus; right?: number; total?: number }>
    correct_answers: Record<string, ExamAnswer | string[]>
}

export type PracticeAttemptStatus = 'in_progress' | 'submitted' | 'auto_submitted' | 'cancelled'

export type PracticeAttemptState = {
    attempt_id: number
    paper_id: number
    paper_title: string
    status: PracticeAttemptStatus
    duration_minutes: number
    question_count: number
    started_at: string
    deadline_at: string
    submitted_at: string | null
    /** Em bấm nộp sau giờ hết hạn, trong 30 giây ân hạn. Hết giờ tự chốt thì không tính muộn. */
    personal: boolean
    late: boolean
    server_now: string
    answers: ExamAnswers
    answers_version: number
    paper: ExamPaper
    /** Chỉ có sau khi nộp hoặc hết giờ. */
    result: PracticeResult | null
}

export type PracticeSaveResult = { answers_version: number; deadline_at: string; server_now: string }

export type QuestionSummary = {
    chapter: string
    topic: string
    checks: [number, boolean][]
    singles: [string, number, boolean | null][]
}

export type BankQuestion = QuestionSummary & {
    paper_id: number
    title: string
    grade: number
    owner: 'student' | 'teacher'
    kind: 'pdf' | 'structured'
    question: ExamQuestion
    status: 'correct' | 'incorrect' | 'pending' | 'unattempted'
}

export type BankResult = {
    status?: PracticeQuestionStatus
    correct?: ExamAnswer | string[]
    right?: number
    total?: number
}
