import { cashAmount, receiptStatus } from './types/receipt'
import { period, showDate, summary, type Balance } from './finance'
import type { HistoryReceipt } from './components/TeacherFinanceRows'

export const financeSheets = ['Tổng quan', 'Học phí', 'Lịch sử thu'] as const
export type FinanceSheet = (typeof financeSheets)[number]

export async function downloadFinance(
    month: string,
    rows: Balance[],
    history: HistoryReceipt[],
    selected: readonly FinanceSheet[],
) {
    if (!selected.length) return
    const { default: writeExcelFile } = await import('write-excel-file/browser')
    const sheet = (sheet: FinanceSheet, headers: string[], data: (number | string)[][]) => ({
        sheet,
        stickyRowsCount: 1,
        columns: headers.map((h) => ({ width: h === 'HS có khoản phải thu' || h === 'Học sinh' || h === 'Ghi chú' || h === 'Lý do hủy' ? 32 : 18 })),
        data: [
            headers.map((value) => ({ value, fontWeight: 'bold' as const, backgroundColor: '#EAF1FB' as const })),
            ...data,
        ],
    })
    const sheets = [
        sheet(
            'Tổng quan',
            ['Kỳ học phí', 'Lớp', 'HS có khoản phải thu', 'Phải thu', 'Đã thu', 'Còn thiếu', 'Chưa đóng đủ'],
            summary(rows).map((r) => [period(month), r.group, r.count, r.expected, r.paid, r.due, r.unpaid]),
        ),
        sheet(
            'Học phí',
            [
                'Kỳ học phí',
                'Lớp',
                'Mã HS',
                'Học sinh',
                'Số buổi',
                'Phải thu',
                'Đã thu',
                'Còn thiếu',
                'Trạng thái',
                'Đóng thừa',
            ],
            rows.map((r) => [period(month), r.group, r.id, r.name, r.lessons?.length ?? 0, r.missing ? "Thiếu đơn giá" : r.expected, r.paid, r.missing ? "—" : r.due, r.status, r.missing ? "—" : Math.max(0, r.paid - r.expected)]),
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
                'Thực thu',
                'Hình thức',
                'Ghi chú',
                'Trạng thái',
                'Ngày hủy',
                'Lý do hủy',
            ],
            history.map((r) => [
                r.id,
                showDate(r.date),
                period(r.month),
                r.student.group,
                r.studentId,
                r.student.name,
                r.amount,
                cashAmount(r),
                r.method,
                r.note,
                receiptStatus(r),
                r.cancellation?.date ? showDate(r.cancellation.date) : '',
                r.cancellation?.reason ?? '',
            ]),
        ),
    ]
    await writeExcelFile(sheets.filter((item) => selected.includes(item.sheet))).toFile(
        'Tài chính - ' + month + '.xlsx',
    )
}
