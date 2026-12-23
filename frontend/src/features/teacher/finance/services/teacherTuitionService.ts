import { authenticatedApi } from '../../../auth/session/authenticatedApi'

export type Charge = { id: number; student_id: number; student: string; amount: number; paid: number }
export type Receipt = {
    id: string
    charge_id: number
    student_id: number
    student: string
    amount: number
    period: string
    received_on: string
    method: 'cash' | 'transfer'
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

export async function postPayment(chargeId: number, payment: Payment) {
    await authenticatedApi.post(root + '/charges/' + chargeId + '/receipts', payment)
}

export async function cancelReceipt(receipt: Receipt, reason: string) {
    await authenticatedApi.put(root + '/charges/' + receipt.charge_id + '/receipts/' + receipt.id + '/cancel', { reason })
}
