import { saveWorkbook, type CellValue, type WorkbookColumn, type WorkbookSheet } from '../../../lib/workbook'
import { cashAmount, receiptStatus } from './types/receipt'
import { period, summary, totals, type Balance } from './finance'
import type { HistoryReceipt } from './components/TeacherFinanceRows'

export const financeSheets = ['Tổng quan', 'Học phí', 'Lịch sử thu'] as const
export type FinanceSheet = (typeof financeSheets)[number]

const text = (label: string, width: number): WorkbookColumn => ({ label, width })
const money = (label: string): WorkbookColumn => ({ label: label + ' (đ)', width: 17, kind: 'money' })
const count = (label: string, width = 12): WorkbookColumn => ({ label, width, kind: 'number' })
const date = (label: string): WorkbookColumn => ({ label, width: 14, kind: 'date' })
const surplus = (r: Balance) => Math.max(0, r.paid - r.expected)

export async function downloadFinance(
    month: string,
    rows: Balance[],
    history: HistoryReceipt[],
    selected: readonly FinanceSheet[],
) {
    if (!selected.length) return
    const total = totals(rows)
    const sheet = (name: FinanceSheet, columns: WorkbookColumn[], data: CellValue[][], sum: CellValue[]): WorkbookSheet =>
        ({ name, columns, rows: data, total: data.length ? sum : undefined })
    const sheets = [
        sheet(
            'Tổng quan',
            [text('Kỳ học phí', 12), text('Lớp', 24), count('HS có khoản phải thu', 14), money('Phải thu'), money('Đã thu'),
                money('Còn thiếu'), count('HS chưa đóng đủ', 14)],
            summary(rows).map((r) => [period(month), r.group, r.count, r.expected, r.paid, r.due, r.unpaid]),
            ['Tổng cộng', '', total.count, total.expected, total.paid, total.due, total.unpaid],
        ),
        sheet(
            'Học phí',
            [text('Kỳ học phí', 12), text('Mã HS', 10), text('Học sinh', 30), text('Lớp', 24), count('Số buổi'), money('Phải thu'),
                money('Đã thu'), money('Còn thiếu'), money('Đóng thừa'), text('Trạng thái', 18)],
            rows.map((r) => [period(month), r.id, r.name, r.group, r.lessons?.length ?? 0, r.expected,
                r.paid, r.missing ? '—' : r.due, r.missing ? '—' : surplus(r), r.status]),
            ['Tổng cộng', '', rows.length + ' học sinh', '', rows.reduce((sum, r) => sum + (r.lessons?.length ?? 0), 0), total.expected,
                total.paid, total.due, rows.reduce((sum, r) => sum + (r.missing ? 0 : surplus(r)), 0), ''],
        ),
        sheet(
            'Lịch sử thu',
            [text('Mã phiếu', 12), date('Ngày thu'), text('Kỳ học phí', 12), text('Mã HS', 10), text('Học sinh', 30), text('Lớp', 24),
                money('Số tiền'), money('Thực thu'), text('Hình thức', 16), text('Trạng thái', 14), text('Ghi chú', 34), date('Ngày hủy'),
                text('Lý do hủy', 30)],
            history.map((r) => [String(r.id), r.date, period(r.month), r.studentId, r.student.name, r.student.group, r.amount,
                cashAmount(r), r.method, receiptStatus(r), r.note, r.cancellation?.date, r.cancellation?.reason]),
            // Phiếu hủy, hoàn và chuyển dư khiến cột Số tiền không cộng được, chỉ Thực thu có nghĩa khi cộng.
            ['Tổng cộng', '', '', '', history.length + ' phiếu', '', '', history.reduce((sum, r) => sum + cashAmount(r), 0), '', '', '', '', ''],
        ),
    ]
    await saveWorkbook('Tài chính - ' + month, sheets.filter((item) => selected.includes(item.name as FinanceSheet)))
}
