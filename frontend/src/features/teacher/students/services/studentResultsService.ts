import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type StudentResults = {
    average: number | null
    highest: number | null
    counted: number
    needs_attention: boolean
    attempts: {
        class_id: number | null
        class_name: string | null
        grade: number | null
        current_grade: boolean
        exam_id: number
        title: string
        attempt_no: number
        status: 'in_progress' | 'submitted' | 'auto_submitted' | 'missing'
        started_at: string
        submitted_at: string | null
        score: number | null
        max_score: number | null
        normalized: number | null
        latest: boolean
    }[]
}

export async function getStudentResults(id: number, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<StudentResults>(`/teacher/students/${id}/results`, { signal })
    return data
}
