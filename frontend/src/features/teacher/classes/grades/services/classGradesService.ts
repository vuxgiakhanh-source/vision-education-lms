import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type GradeCellStatus = 'scored' | 'ungraded' | 'in_progress' | 'open' | 'missing' | 'not_assigned'

export type ClassGrades = {
    name: string
    exams: { id: number; title: string; opens_at: string; closes_at: string }[]
    students: {
        id: number
        full_name: string
        date_of_birth?: string | null
        average: number | null
        needs_attention: boolean
        cells: { exam_id: number; status: GradeCellStatus; score: number | null }[]
    }[]
}

export async function getClassGrades(classId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<ClassGrades>(`/teacher/classes/${classId}/grades`, { signal })).data
}

export type GradeReport = {
    exams: ClassGrades['exams']
    cells: Record<number, ClassGrades['students'][number]['cells']>
    current: { students: { id: number; name: string; birthDate: string | null; score: number | null }[] }
}

export async function getSessionGrades(classId: number, sessionId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<GradeReport>(
        `/teacher/reports/classes/${classId}/sessions/${sessionId}/grades`, { signal },
    )).data
}