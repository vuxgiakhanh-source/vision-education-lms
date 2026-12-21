export const methods = ['Chuyển khoản', 'Tiền mặt'] as const
export type Receipt = {
    id: number | string
    studentId: string
    month: string
    date: string
    amount: number
    method: (typeof methods)[number]
    note: string
    cancellation?: { reason: string; date: string }
}
