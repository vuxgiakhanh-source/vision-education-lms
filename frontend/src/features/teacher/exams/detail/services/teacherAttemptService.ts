import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

export type LateSubmission = {
    late_id: number
    attempt_id: number
    attempt_no: number
    student_id: number
    received_at: string
    receipt_code: string | null
    decision: 'pending' | 'accepted' | 'rejected'
    official_count: number
    late_count: number
    changed_count: number
    official_digest: string
    in_progress: boolean
}

export type AttemptAction =
    | { kind: 'force-submit' | 'reopen'; attemptId: number; name: string }
    | { kind: 'accept' | 'reject'; item: LateSubmission; name: string }

export async function listLateSubmissions(examId: number, signal: AbortSignal) {
    return (await authenticatedApi.get<LateSubmission[]>(`/teacher/exams/${examId}/late-submissions`, { signal })).data
}

type ActionResult = { receipt_code?: string | null; deadline_at?: string | null; score?: string | number | null }

export async function applyAttemptAction(examId: number, action: AttemptAction, reason: string, minutes: number) {
    const base = `/teacher/exams/${examId}`
    if ('item' in action) {
        return (await authenticatedApi.post<ActionResult>(`${base}/late-submissions/${action.item.late_id}/decision`, {
            accept: action.kind === 'accept', reason, official_digest: action.item.official_digest,
        })).data
    }
    return (await authenticatedApi.post<ActionResult>(`${base}/attempts/${action.attemptId}/${action.kind}`,
        action.kind === 'reopen' ? { reason, minutes } : { reason },
    )).data
}
