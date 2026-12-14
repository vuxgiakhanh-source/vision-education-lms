import { historyFor, period, showDate, summary, type Balance } from './finance'
import type { Receipt } from './types/receipt'

export const financeSheets = ['Tổng quan', 'Học phí', 'Lịch sử thu'] as const
export type FinanceSheet = (typeof financeSheets)[number]

export async function downloadFinance(
    month: string,
    rows: Balance[],
    receipts: Receipt[],
    selected: readonly FinanceSheet[],
    byDate = false,
) {
    if (!selected.length) return
    const { default: writeExcelFile } = await import('write-excel-file/browser')
    const sheet = (sheet: FinanceSheet, headers: string[], data: (number | string)[][]) => ({
        sheet,
        stickyRowsCount: 1,
        columns: headers.map((h) => ({ width: h === 'Học sinh' || h === 'Ghi chú' || h === 'Lý do hủy' ? 32 : 18 })),
        data: [
            headers.map((value) => ({ value, fontWeight: 'bold' as const, backgroundColor: '#EAF1FB' as const })),
            ...data,
        ],
    })
    const sheets = [
        sheet(
            'Tổng quan',
            ['Kỳ học phí', 'Lớp', 'Sĩ số', 'Phải thu', 'Đã thu', 'Còn thiếu', 'Chưa đóng đủ'],
            summary(rows).map((r) => [period(month), r.group, r.count, r.expected, r.paid, r.due, r.unpaid]),
        ),
        sheet(
            'Học phí',
            [
                'Kỳ học phí',
                'Lớp',
                'Mã HS',
                'Học sinh',
                'Buổi tính phí',
                'Phải thu',
                'Đã thu',
                'Còn thiếu',
                'Trạng thái',
            ],
            rows.map((r) => [period(month), r.group, r.id, r.name, r.sessions, r.expected, r.paid, r.due, r.status]),
        ),
        sheet(
            'Lịch sử thu',
            [
                'Mã phiếu',
                'Ngày thu',
                'Kỳ học phí',
                'Lớp',
                'Mã HS',
                'Học sinh',
                'Số tiền',
                'Hình thức',
                'Ghi chú',
                'Trạng thái',
                'Ngày hủy',
                'Lý do hủy',
            ],
            historyFor(rows, receipts, month, byDate).map((r) => [
                r.id,
                showDate(r.date),
                period(r.month),
                r.student.group,
                r.studentId,
                r.student.name,
                r.amount,
                r.method,
                r.note,
                r.cancellation ? 'Đã hủy' : 'Đã thu',
                r.cancellation?.date ? showDate(r.cancellation.date) : '',
                r.cancellation?.reason ?? '',
            ]),
        ),
    ]
    await writeExcelFile(sheets.filter((item) => selected.includes(item.sheet))).toFile(
        'Tài chính mẫu - ' + month + '.xlsx',
    )
}
