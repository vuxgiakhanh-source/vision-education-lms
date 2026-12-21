import type { Receipt } from './types/receipt'

export const money = (value: number) => value.toLocaleString('vi-VN') + ' ₫'
export const period = (month: string) => month.split('-').reverse().join('/')
export const showDate = (date: string) => date.split('-').reverse().join('/')

export type TuitionCharge = {
    id: string
    name: string
    group: string
    sessions: number
    attended: number
    expected: number
}

export function recordReceipt(receipts: Receipt[], entry: Receipt): Receipt[] {
    if (entry.cancellation) return receipts.map(row => row.id === entry.id ? entry : row)
    return [...receipts, { ...entry, id: receipts.length + 1 }]
}

export function balances(month: string, receipts: Receipt[], charges: TuitionCharge[]) {
    const payments = new Map<string, number>()
    for (const r of receipts) {
        if (!r.cancellation && r.month === month) payments.set(r.studentId, (payments.get(r.studentId) ?? 0) + r.amount)
    }
    return charges.map((student) => {
        const { expected } = student
        const paid = payments.get(student.id) ?? 0
        return {
            ...student,
            paid,
            due: expected - paid,
            status: paid === expected ? 'Đã đóng đủ' : paid ? 'Đóng một phần' : 'Chưa đóng',
        }
    })
}
export type Balance = ReturnType<typeof balances>[number]
export function totals(rows: Balance[]) {
    const expected = rows.reduce((a, r) => a + r.expected, 0)
    const paid = rows.reduce((a, r) => a + r.paid, 0)
    const sessions = rows.reduce((a, r) => a + r.sessions, 0)
    const attended = rows.reduce((a, r) => a + r.attended, 0)
    return {
        count: rows.length,
        expected,
        paid,
        due: expected - paid,
        unpaid: rows.filter((r) => r.due > 0).length,
        attendance: sessions ? (100 * attended) / sessions : null,
    }
}
export function summary(rows: Balance[]) {
    const groups = [...new Set(rows.map(row => row.group))]
    return groups.map((group) => ({ group, ...totals(rows.filter((r) => r.group === group)) })).filter((r) => r.count)
}

export function historyFor(rows: Balance[], receipts: Receipt[], month: string, byDate = false) {
    const people = new Map(rows.map((row) => [row.id, row]))
    return receipts
        .flatMap((receipt) => {
            const student = people.get(receipt.studentId)
            const key = byDate ? receipt.date.slice(0, 7) : receipt.month
            return student && key === month ? [{ ...receipt, student }] : []
        })
        .sort((a, b) => b.date.localeCompare(a.date) || String(b.id).localeCompare(String(a.id), undefined, { numeric: true }))
}
