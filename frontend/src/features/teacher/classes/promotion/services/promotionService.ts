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
    can_undo: boolean
}

const url = '/teacher/classes/promotion'

export async function getPromotionStudents(signal: AbortSignal) {
    return (await authenticatedApi.get<{ students: PromotionStudent[] }>(url, { signal })).data.students
}

function selection(students: PromotionStudent[]) {
    return { students: students.map(({ student_id, version }) => ({ student_id, version })) }
}

export async function promoteStudents(students: PromotionStudent[]) {
    return (await authenticatedApi.post<{ promoted: number }>(url, selection(students))).data.promoted
}

export async function undoPromotion(students: PromotionStudent[]) {
    return (await authenticatedApi.post<{ promoted: number }>(`${url}/undo`, selection(students))).data.promoted
}
