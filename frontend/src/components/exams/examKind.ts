export const examKindLabels = {
    exam: 'Thi tập trung',
    homework: 'Bài tập',
    practice: 'Luyện tập',
} as const

export type ExamKind = keyof typeof examKindLabels
