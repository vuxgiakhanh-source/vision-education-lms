import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type PublishedExam = {
    exam_id: number
    title: string
    state: 'upcoming' | 'open' | 'ended' | 'cancelled'
    opens_at: string
    closes_at: string
    participants: number
    submitted_students: number
    class_names: string[]
}

export async function listPublishedExams(signal: AbortSignal): Promise<PublishedExam[]> {
    const { data } = await authenticatedApi.get<PublishedExam[]>('/teacher/exams/published', { signal })
    return data
}

export type ExamMonitorStudent = {
    student_id: number
    full_name: string
    state: 'not_started' | 'in_progress' | 'disconnected' | 'submitted' | 'auto_submitted'
}

export async function listExamMonitorStudents(examId: number, signal: AbortSignal): Promise<ExamMonitorStudent[]> {
    const { data } = await authenticatedApi.get<{ students: ExamMonitorStudent[] }>(
        `/teacher/exams/${examId}/monitor`, { signal },
    )
    return data.students
}
