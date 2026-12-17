export type StudentPreview = {
    studentId?: number
    phone?: string
    name: string
    present: string
    percent: number
    score: string
    gender?: string | null
    meta: string
    alert: boolean
    other: string
    guardian: string
    note: string
    records: string[][]
}

export type NewStudentPreview = StudentPreview & {
    phone: string
    school: string
    grade: number
    classId: string
}
