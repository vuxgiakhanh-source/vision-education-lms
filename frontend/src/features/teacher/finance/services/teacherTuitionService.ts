import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type LessonFee = {
    session_id: number; starts_at: string; ends_at: string; classroom: string; topic: string
    original_day: string | null; original_class: string | null; amount: number | null; special: boolean
}
export type Charge = { credit?: number; outgoing?: number; automatic: boolean; lessons: LessonFee[]; missing: boolean; id: number | null; student_id: number; student: string; amount: number; paid: number }
export type Receipt = {
    id: string
    kind?: 'payment' | 'carry' | 'refund'
    replaces_id?: string | null
    replacement_id?: string | null
    charge_id: number | null
    student_id: number
    student: string
    amount: number
    period: string
    received_on: string
    method: 'cash' | 'transfer' | 'credit'
    cancelled_at: string | null
    cancellation_reason: string | null
}
export type Ledger = { charges: Charge[]; receipts: Receipt[] }

const root = '/teacher/finance'

export async function monthlyAttendance(month: string, signal: AbortSignal) {
    const { data } = await authenticatedApi.get<{
        class_id: number; class_name: string; grade: number; present: number; absent: number
    }[]>('/teacher/classes/attendance/monthly-totals', { params: { month }, signal })
    return data.flatMap(row => {
        const marked = row.present + row.absent
        return marked ? [{ ...row, rate: 100 * row.present / marked }] : []
    })
}

export async function readLedger(period: string, receivedPeriod: string, signal: AbortSignal) {
    return (await authenticatedApi.get<Ledger>(root, {
        params: { period: period + '-01', received_period: receivedPeriod + '-01' }, signal,
    })).data
}

export async function createCharge(period: string, student_id: number, amount: number) {
    await authenticatedApi.post(root + '/charges/' + period + '-01', { student_id, amount })
}

export type Payment = { amount: number; received_on: string; method: 'cash' | 'transfer'; client_key: string }

export async function updateCharge(charge: Charge, amount: number) {
    await authenticatedApi.put(root + '/charges/' + charge.id, { amount, previous_amount: charge.amount })
}

export async function postAttendancePayment(month: string, charge: Charge, payment: Payment) {
    await authenticatedApi.post(root + '/attendance/receipts', {
        ...payment, student_id: charge.student_id, period: month + '-01',
        expected: charge.amount, previous_paid: charge.paid,
    })
}

export async function postPayment(chargeId: number, payment: Payment) {
    await authenticatedApi.post(root + '/charges/' + chargeId + '/receipts', payment)
}

export async function cancelReceipt(receipt: Receipt, reason: string) {
    await authenticatedApi.put(root + '/charges/' + receipt.charge_id + '/receipts/' + receipt.id + '/cancel', { reason })
}

export type Rate = {
    id: number
    scope: 'grade' | 'student' | 'session'
    target: number
    kind: 'fixed' | 'percent' | 'discount'
    value: number
    starts_on: string
    ends_on: string | null
}

type Person = { id: number; name: string; grade: number; active: boolean }
export type Prices = {
    revision: number
    rates: Rate[]
    students: Person[]
    sessions: (Person & { day: string; week: number | null; time: string })[]
}

export async function readPrices(signal: AbortSignal) {
    return (await authenticatedApi.get<Prices>(root + '/rates', { signal })).data
}

export async function saveRate(rate: Omit<Rate, 'id'> & { id?: number; revision: number }) {
    await authenticatedApi.put(root + '/rates', rate)
}

export async function adjustSurplus(data: {
    student_id: number; period: string; expected: number; previous_paid: number
    amount: number; client_key: string; kind: 'carry' | 'refund'
    reason?: string; occurred_on?: string; method?: Payment['method']
}) {
    await authenticatedApi.post(root + '/adjustments', data)
}

export async function correctReceipt(receipt: Receipt, source: Charge, target: Charge, month: string,
    payment: Payment, reason: string) {
    await authenticatedApi.post(root + '/charges/' + receipt.charge_id + '/receipts/' + receipt.id + '/correct', {
        ...payment, reason, student_id: target.student_id, period: month + '-01',
        expected: target.amount, previous_paid: target.paid, source_expected: source.amount, source_paid: source.paid,
    })
}
