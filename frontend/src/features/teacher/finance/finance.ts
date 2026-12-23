import type { Receipt } from './types/receipt'

export const money = (value: number) => value.toLocaleString('vi-VN') + ' ₫'
export const period = (month: string) => month.split('-').reverse().join('/')
export const showDate = (date: string) => date.split('-').reverse().join('/')

export type TuitionCharge = {
    id: string
    name: string
    group: string
    expected: number
    lessons?: import('./services/teacherTuitionService').LessonFee[]
    missing?: boolean
    manual?: boolean
    credit?: number
    outgoing?: number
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
    return {
        count: rows.filter(r => r.expected > 0 && !r.missing).length,
        expected,
        paid,
        due: rows.reduce((sum, r) => sum + Math.max(0, r.due), 0),
        unpaid: rows.filter((r) => r.due > 0).length,
    }
}
export function summary(rows: Balance[]) {
    const groups = [...new Set(rows.map(row => row.group))]
    return groups.map((group) => ({ group, ...totals(rows.filter((r) => r.group === group)) })).filter((r) => r.count || r.paid || r.expected)
}
