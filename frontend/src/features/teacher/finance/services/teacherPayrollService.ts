import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type Rate = { starts_on: string; ends_on?: string | null; amount: number | null; version: number }
export type Lesson = {
    session_id: number; name: string; starts_at: string; scheduled_id: number | null
    version: number; issue?: string; reason: string | null; personal?: boolean
    amount?: number | null; common?: number | null
}
export type Person = {
    id: number; name: string; active: boolean; count: number; amount: number; paid: number
    missing_rates: number; payment_version: number; rates: Rate[]; lessons: Lesson[]
}
export type Report = {
    assistants: Person[]; rates: Rate[]; pending: Lesson[]; excluded: Lesson[]
    month: string; subtotal: number; completed: number
}
const root = '/teacher/finance/payroll'
export async function payroll(month: string, signal: AbortSignal) {
    return (await authenticatedApi.get<Report>(root, { params: { month }, signal })).data
}
export function saveSalary(rate: Rate, person?: Person) {
    return authenticatedApi.put(root + (person ? '/assistants/' + person.id : '') + '/rate', rate)
}
export function decideWork(lesson: Lesson, assistant_id: number | null, reason: string) {
    return authenticatedApi.put(root + '/sessions/' + lesson.session_id, {
        scheduled_id: lesson.scheduled_id, version: lesson.version, assistant_id, reason,
    })
}
export function recordPayment(person: Person, month: string, undo: boolean) {
    return authenticatedApi.put(root + '/assistants/' + person.id + '/payment', {
        month, undo, total: person.amount, version: person.payment_version,
    })
}

// Khóa trợ giảng nằm ở module admin; trang Lương chỉ là nơi giáo viên thấy từng trợ giảng.
export type LockInfo = { name: string; version: number; active: boolean; classes: { id: number; name: string }[]; upcoming: number }
export async function lockInfo(id: number, signal: AbortSignal) {
    return (await authenticatedApi.get<LockInfo>('/teacher/assistants/' + id + '/lock', { signal })).data
}
export function lockAssistant(info: LockInfo, id: number) {
    return authenticatedApi.put('/teacher/assistants/' + id + '/lock', null, { params: { version: info.version } })
}
