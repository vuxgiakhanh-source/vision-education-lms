import { TeacherLessonFees } from './TeacherLessonFees'
import { CircleCheck, ChevronRight } from 'lucide-react'
import { period, money, showDate, type Balance } from '../finance'
import { receiptStatus, type Receipt } from '../types/receipt'
import type { Selection } from './TeacherReceiptDialog'
import s from '../TeacherFinance.module.css'

type SelectReceipt = (selection: Selection) => void

export function TeacherTuitionRow({ month, student, setSelection, onSurplus, disabled }: {
    month: string
    student: Balance
    setSelection: SelectReceipt
    onSurplus: () => void
    disabled: boolean
}) {
    return (
        <tr>
            <td className={s.person}>
                <strong>{student.name}</strong>
                <small>
                    {student.id} · {student.group === 'Chưa xếp lớp' ? student.group : 'Lớp ' + student.group}
                </small>
            </td>
            <td className={s.lessons}><TeacherLessonFees month={month} student={student}/></td>
            <td data-label="Phải thu">{student.missing ? '—' : money(student.expected)}</td>
            <td data-label="Đã thu">{money(student.paid)}
                {!!student.credit && <small>Tháng trước +{money(student.credit)}</small>}
                {!!student.outgoing && <small>Đã xử lý −{money(student.outgoing)}</small>}</td>
            <td data-label="Còn thiếu" className={student.due ? s.due : undefined}>
                <strong>{student.missing ? '—' : money(student.due)}</strong>
            </td>
            <td>
                <span
                    className={s.tag}
                    data-state={student.missing || student.paid > student.expected ? 'partial' : !student.due ? 'paid' : student.paid ? 'partial' : 'open'}
                >
                    {student.status}{!student.missing && student.paid > student.expected && ' ' + money(student.paid - student.expected)}
                </span>
            </td>
            <td>
                {student.missing ? '—' : student.paid > student.expected ?
                    <button className={s.collect} disabled={disabled} onClick={onSurplus}>Xử lý dư</button> : student.due ? (
                    <button
                        type="button"
                        className={s.collect}
                        disabled={disabled}
                        aria-label={'Thu tiền ' + student.name}
                        onClick={() => setSelection({ student })}
                    >
                        Thu tiền
                    </button>
                ) : (
                    <CircleCheck
                        className={s.done}
                        size={20}
                        aria-label="Đã thu đủ"
                    />
                )}
            </td>
        </tr>
    )
}

export type HistoryReceipt = Receipt & { student: Balance }

type HistoryProps = {
    receipt: HistoryReceipt
    onView: (receipt: HistoryReceipt) => void
}

export function TeacherHistoryRow({ receipt, onView }: HistoryProps) {
    return (
        <tr>
            <td>
                <strong>{showDate(receipt.date)}</strong>
                <small title={String(receipt.id)}>#{String(receipt.id).slice(0, 8)}</small>
            </td>
            <td className={s.person}>
                <strong>{receipt.student.name}</strong>
                <small>
                    {receipt.studentId} · {receipt.student.group}
                </small>
            </td>
            <td data-label="Kỳ học phí">{period(receipt.month)}</td>
            <td data-label="Số tiền">
                {receipt.cancellation ? (
                    <del>{money(receipt.amount)}</del>
                ) : (
                    <strong>{receipt.kind === 'refund' && '−'}{money(receipt.amount)}</strong>
                )}
            </td>
            <td data-label="Hình thức">{receipt.method}</td>
            <td>
                <span className={s.tag} data-state={receipt.cancellation ? 'open' : 'paid'}>
                    {receiptStatus(receipt)}
                </span>
            </td>
            <td>
                <button
                    className={s.view}
                    aria-label={'Chi tiết phiếu ' + receipt.id}
                    onClick={() => onView(receipt)}
                >
                    Chi tiết <ChevronRight size={15} />
                </button>
            </td>
        </tr>
    )
}
