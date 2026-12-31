import type { LessonFee } from './services/teacherTuitionService'

export const money = (value: number) => value.toLocaleString('vi-VN') + ' ₫'
/** Ô nhập tiền: giữ lại chữ số, nhận cả 70000 lẫn 70.000. */
export const moneyDigits = (text: string) => text.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 9)
export const moneyField = (digits: string) => digits && Number(digits).toLocaleString('vi-VN')
export const period = (month: string) => month.split('-').reverse().join('/')
export const showDate = (date: string) => date.split('-').reverse().join('/')

export type Balance = {
    id: string
    name: string
    group: string
    expected: number
    paid: number
    due: number
    status: string
    lessons?: LessonFee[]
    missing?: boolean
    credit?: number
    outgoing?: number
}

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
