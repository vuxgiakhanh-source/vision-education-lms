export const examKindLabels = {
    exam: 'Bài thi',
    homework: 'Bài tập',
    practice: 'Luyện tập',
} as const

export type ExamKind = keyof typeof examKindLabels
