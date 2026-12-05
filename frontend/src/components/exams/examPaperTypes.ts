export type ExamAnswer = string | Record<string, boolean>
export type ExamAnswers = Record<string, ExamAnswer>

export type ExamQuestionBlock = {
    kind: 'text' | 'formula' | 'image' | 'table'
    text: string
    latex: string
    ref?: string
    rows?: ExamQuestionBlock[][][]
}
export type ExamQuestion = {
    id: string
    number: number
    type: 'multiple_choice' | 'true_false' | 'short_answer'
    options?: string[] | null
    option_labels?: Record<string, string> | null
    statements?: string[] | null
    page?: number | null
    content?: { stem: ExamQuestionBlock[]; options: Record<string, ExamQuestionBlock[]>; edits: Record<string, string> } | null
}

export type ExamPaper = { kind: 'pdf' | 'structured'; title: string; has_file: boolean; page_view?: boolean; sections: { title: string; questions: ExamQuestion[] }[] }
export type ExamScore = { score: string | number | null; max_score: string | number | null }
export type ExamReviewData = ExamScore & {
    paper: ExamPaper
    answers: ExamAnswers
    correct_answers?: Record<string, ExamAnswer | string[]>
    short_answer_matches?: Record<string, boolean>
}
