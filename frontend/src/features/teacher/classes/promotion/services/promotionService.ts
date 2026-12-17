import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type PromotionStudent = {
    student_id: number
    full_name: string
    phone_number: string
    grade: number
    next_grade: number
    version: number
    status: 'ready' | 'in_class' | 'promoted'
    promoted_at: string | null
}

const url = '/teacher/classes/promotion'

export async function getPromotionStudents(signal: AbortSignal) {
    return (await authenticatedApi.get<{ students: PromotionStudent[] }>(url, { signal })).data.students
}

export async function promoteStudents(students: PromotionStudent[]) {
    const { data } = await authenticatedApi.post<{ promoted: number }>(url, {
        students: students.map(({ student_id, version }) => ({ student_id, version })),
    })
    return data.promoted
}
