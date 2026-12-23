import type { ExamAnswer, ExamAnswers, ExamPaper, ExamQuestion } from '../../../../components/exams/examPaperTypes'

export type StudentPracticePaper = {
    owner?: 'student'
    grade?: number
    category?: string
    chapters?: string[]
    id: number
    title: string
    kind: 'pdf' | 'structured'
    question_count: number
    duration_minutes: number | null
    status: 'unattempted' | 'in-progress' | 'attempted'
}

export type PracticeHistoryItem = {
    random_id?: number
    attempt_id: number | null
    paper_id: number | null
    paper_title: string
    submitted_at: string
    available: boolean
    days_ago: number
    seconds: number
    correct: number
    checked: number
    gradable: number
    practiced: number
    question_count: number
}

export type SavedCollection = {
    id: string
    title: string
    questions: [number, string][]
    grade: number
    status: StudentPracticePaper['status']
}

export type StudentPracticePapers = {
    collections?: SavedCollection[]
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
    owner?: 'teacher' | 'student'
    grade?: number | null
    lesson?: string
    exercise_type?: string
    chapter: string
    topic: string
    checks: [number, boolean][]
    singles: [string, number, boolean | null][]
}

export type KnowledgeFolder = { id: string; parent: string; name: string; kind: 'folder' | 'type' }

export type BankQuestion = QuestionSummary & {
    shared_classification: boolean
    difficulty?: 'Nhận biết' | 'Thông hiểu' | 'Vận dụng' | 'Vận dụng cao' | null
    paper_id: number
    title: string
    grade: number
    owner: 'student' | 'teacher'
    kind: 'pdf' | 'structured'
    question: ExamQuestion
    status: 'correct' | 'incorrect' | 'pending' | 'unattempted'
}

export type PendingRandom = {
    collection_id?: string
    key: string
    title: string
    questions: [number, string][]
    answered: number
    checked: number
    correct: number
    elapsed: number
}

export type RandomProgress = {
    key: string
    index: number
    total: number
    topic: string
    difficulty: string | null
    elapsed: number
}

export type RandomReview = {
    item: BankQuestion | null
    result: (BankResult & { answer: ExamAnswer }) | null
}

export type BankResult = {
    status?: PracticeQuestionStatus
    correct?: ExamAnswer | string[]
    right?: number
    total?: number
}
