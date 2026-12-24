import { authenticatedApi } from '../../../../auth/session/authenticatedApi'

const path = '/teacher/schedule/shifts'
type Staff = Record<number, string>
export type Shift = {
    id: number
    name: string
    owner: number
    start: string
    end: string
    kind: 'primary' | 'cover' | 'swap'
}
type Request = { id: number; sender: number; recipient: number | null; source: Shift; exchange: Shift | null }
type Board = { staff: Staff; me: number; shifts: Shift[]; requests: Request[] }
type Month = { completed: number; month: string; now: string; shifts: Shift[] }
type Assignment = { current: number | null; staff: Staff }

export async function loadAssignment(key: string, signal: AbortSignal) {
    return (await authenticatedApi.get<Assignment>(path + '/assignment', {
        params: { class_id: Number(key) || undefined }, signal,
    })).data
}

export async function loadMonth(_key: string, signal: AbortSignal) {
    const data = (await authenticatedApi.get<Month>(path + '/month', { signal })).data
    return { ...data, offset: Date.parse(data.now) - Date.now() }
}

export async function loadBoard(_key: string, signal: AbortSignal) {
    return (await authenticatedApi.get<Board>(path, { signal })).data
}

export function offer(session: number, recipient: number, exchange: number) {
    return authenticatedApi.post(path, {
        session_id: session, recipient_id: recipient || null, exchange_id: exchange || null,
    })
}

export function decide(id: number, action: 'accept' | 'reject' | 'cancel') {
    return authenticatedApi.put(path + '/' + id, { action })
}

export function shiftLabel(shift: Shift) {
    return [shift.name, shift.start.slice(5, 10).split('-').reverse().join('/'),
        shift.start.slice(11, 16) + '–' + shift.end.slice(11, 16)].join(' · ')
}

export type ClassDuty = {
    owner: number | null
    actual: number | null
    kind: Shift['kind'] | 'pending' | 'confirmed' | 'excluded'
    start: string
    end: string
    ended: boolean
    version: number
}

export type ClassDuties = {
    staff: Record<number, { name: string; active: boolean }>
    sessions: Record<number, ClassDuty>
}

export async function loadClassDuties(id: string, signal: AbortSignal) {
    return (await authenticatedApi.get<ClassDuties>(path + '/class/' + id, { signal })).data
}

export function changeDuty(id: number, duty: ClassDuty, assistant: number | null, reason: string) {
    if (duty.ended) {
        return authenticatedApi.put('/teacher/finance/payroll/sessions/' + id, {
            scheduled_id: duty.owner, version: duty.version, assistant_id: assistant, reason,
        })
    }
    return authenticatedApi.put(path + '/session/' + id, {
        previous_id: duty.owner, assistant_id: assistant, starts_at: duty.start, ends_at: duty.end,
    })
}
