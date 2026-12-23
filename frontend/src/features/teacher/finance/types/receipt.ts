export const methods = ['Chuyển khoản', 'Tiền mặt'] as const
export type Receipt = {
    id: number | string
    kind?: 'payment' | 'carry' | 'refund'
    replacement?: string | null
    studentId: string
    month: string
    date: string
    amount: number
    method: (typeof methods)[number] | 'Cấn trừ'
    note: string
    cancellation?: { reason: string; date: string }
}

export function receiptStatus(r: Receipt) {
    if (r.kind === 'carry') return 'Chuyển dư'
    if (r.kind === 'refund') return 'Đã hoàn'
    if (r.replacement) return 'Đã sửa'
    return r.cancellation ? 'Đã hủy' : 'Đã thu'
}

export function cashAmount(r: Receipt) {
    return r.cancellation || r.kind === 'carry' ? 0 : r.kind === 'refund' ? -r.amount : r.amount
}
