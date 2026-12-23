import { authenticatedApi } from '../../../auth/session/authenticatedApi'

type Session = { session_id: number; starts_at: string; ends_at: string }
export type Enrollment = {
    actions: Action[]
    version: number
    grade: number
    withdrawn: boolean
    finished: boolean
    permanent: {
        current_class: { class_name: string } | null
        current_enrollment_id: number | null
        options: { class_id: number; class_name: string; is_full: boolean; first_session: Session | null }[]
    }
    temporary: {
        source: { teaching_week: number | null; original_session_id: number; current_session_id: number; enrollment_id: number; starts_at: string; topic: string } | null
        options: Session[]
    } | null
    session_classes: Record<number, string>
}
export type Action = 'assign' | 'leave' | 'withdraw' | 'resume' | 'permanent' | 'temporary' | 'correct_grade'
const url = (id: number) => `/teacher/students/${id}/enrollment`

export async function enrollmentOptions(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<Enrollment>(url(id), { signal })).data
}

export async function changeEnrollment(id: number, data: Enrollment, action: Action, target: number) {
    const enrollment = data.permanent.current_enrollment_id
    if (action === 'temporary') {
        const source = data.temporary?.source
        const session = data.temporary?.options.find(s => s.session_id === target)
        if (!source || !session) throw new Error()
        return authenticatedApi.put(`${url(id)}/temporary/${source.original_session_id}`, {
            expected_week: source.teaching_week,
            expected_enrollment_id: source.enrollment_id, expected_current_session_id: source.current_session_id,
            target_session_id: target, expected_target_starts_at: session.starts_at, expected_target_ends_at: session.ends_at,
        })
    }
    if (action === 'permanent') {
        return authenticatedApi.post(url(id) + '/permanent', {
            target_class_id: target, expected_current_enrollment_id: enrollment,
            expected_first_session: data.permanent.options.find(c => c.class_id === target)?.first_session,
        })
    }
    return authenticatedApi.post(url(id), {
        action, enrollment_id: enrollment, version: data.version, class_id: action === 'assign' ? target : null,
        grade: action === 'correct_grade' ? target : null,
    })
}
