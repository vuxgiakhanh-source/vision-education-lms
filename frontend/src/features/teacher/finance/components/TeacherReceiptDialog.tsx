import { dangerButton, primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { DateInput } from '../../../../components/DateInput'
import { useEffect, useRef, useState } from 'react'
import { ReceiptText } from 'lucide-react'
import { receiptStatus, methods, type Receipt } from '../types/receipt'
import { money, moneyDigits, moneyField, period, showDate, type Balance } from '../finance'
import s from '../teacherFinanceClasses'

export type Selection = { student: Balance; receipt?: Receipt }

export function TeacherReceiptDialog({
    selection,
    month,
    today,
    onClose,
    onSave,
    onEdit,
    unavailable = false,
    busy = false,
    receiptCancelled = false,
    error = '',
    lost = false,
}: {
    selection: Selection
    month: string
    today: string
    onClose: () => void
    onEdit: () => void
    onSave: (entry: Receipt) => void
    unavailable?: boolean
    busy?: boolean
    receiptCancelled?: boolean
    error?: string
    /** Đã gửi phiếu nhưng mất phản hồi: giữ nguyên nội dung và chỉ cho gửi lại đúng phiếu đó. */
    lost?: boolean
}) {
    const ref = useRef<HTMLDialogElement>(null)
    const { student, receipt } = selection
    const editable = receipt && !receipt.cancellation && receipt.kind !== 'carry' && receipt.kind !== 'refund'
    const [cancelling, setCancelling] = useState(false)
    const [amount, setAmount] = useState(String(student.due))
    const value = Number(amount)
    const valid = /^\d+$/.test(amount) && value > 0 && value <= student.due
    useEffect(() => {
        ref.current?.showModal()
    }, [])
    return (
        <dialog className={s.dialog} ref={ref} onClose={onClose} onCancel={event => {
            if (busy) event.preventDefault()
        }} aria-labelledby="receipt-title">
            <form
                onSubmit={(e) => {
                    e.preventDefault()
                    if (busy || unavailable || receiptCancelled) return
                    const data = new FormData(e.currentTarget)
                    const note = String(data.get('note') ?? '').trim()
                    if (receipt) {
                        if (!cancelling || receipt.cancellation || !note) return
                        onSave({ ...receipt, cancellation: { reason: note, date: today } })
                    } else {
                        if (!valid) return
                        onSave({
                            id: 0,
                            studentId: student.id,
                            amount: value,
                            date: String(data.get('date')),
                            month,
                            method: data.get('method') === methods[1] ? methods[1] : methods[0],
                            note,
                        })
                    }
                }}
            >
                <DialogHead icon={ReceiptText} title={<span title={String(receipt?.id ?? "")}>{receiptCancelled ? 'Phiếu thu đã hủy' : receipt
                            ? (cancelling ? 'Hủy phiếu thu #' : receipt.kind === 'carry' ? 'Chuyển dư #' : receipt.kind === 'refund' ? 'Hoàn tiền #' : 'Phiếu thu #') + String(receipt.id).slice(0, 8)
                            : 'Xác nhận thu học phí'}</span>} id="receipt-title" flush busy={busy} onClose={onClose} />
                <div className={s.identity}>
                    <strong>{student.name}</strong>
                    <p>
                        {student.id} · Lớp {student.group} · Học phí tháng {period(month)}
                    </p>
                </div>
                {receiptCancelled ? (
                    <>
                        <p role="alert">{error}</p>
                        <footer>
                            <button type="button" className={primaryButton} onClick={onClose}>Quay lại</button>
                        </footer>
                    </>
                ) : receipt && !cancelling ? (
                    <>
                        <div className={s.details}>
                            <span className={s.tag + ' justify-self-start'} data-state={receipt.cancellation ? 'open' : 'paid'}>{receiptStatus(receipt)}</span>
                            <strong>{money(receipt.amount)}</strong>
                            <p>
                                {showDate(receipt.date)} · {receipt.method}
                            </p>
                            {receipt.note && <p style={{overflowWrap: 'anywhere'}}>{receipt.note}</p>}
                            {receipt.cancellation && (
                                <p>
                                    {receipt.replacement ? 'Đã sửa' : 'Đã hủy'} ngày {showDate(receipt.cancellation.date)} · {receipt.cancellation.reason}
                                </p>
                            )}
                        </div>
                        <footer>
                            {editable && (
                                <button className={dangerButton} type="button" onClick={() => setCancelling(true)}>
                                    Hủy phiếu
                                </button>
                            )}
                            <button className={secondaryButton} type="button" onClick={onClose}>Đóng</button>
                            {editable && <button type="button" className={primaryButton} disabled={unavailable} onClick={onEdit}>Sửa phiếu</button>}
                        </footer>
                    </>
                ) : (
                    <>
                        {receipt ? (
                            <p>
                                Hủy khoản {money(receipt.amount)} thu ngày {showDate(receipt.date)}. Số tiền còn thiếu
                                sẽ tăng thêm {money(receipt.amount)}. Phiếu gốc vẫn nằm trong lịch sử.
                            </p>
                        ) : (
                            <>
                                <label>
                                    Số tiền thu (đồng)
                                    <input
                                        name="amount"
                                        readOnly={lost}
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="off"
                                        required
                                        value={moneyField(amount)}
                                        onChange={(e) => setAmount(moneyDigits(e.target.value))}
                                    />
                                </label>
                                <p aria-live="polite">
                                    {valid
                                        ? 'Còn thiếu sau khi thu ' + money(student.due - value)
                                        : 'Nhập từ 1 đến ' + money(student.due)}
                                </p>
                                <div className={s.pair}>
                                    <label>
                                        Ngày thu
                                        <DateInput name="date" label="Ngày thu" disabled={lost} min="2000-01-01" required defaultValue={today} max={today < '2100-12-31' ? today : '2100-12-31'} />
                                    </label>
                                    <label>
                                        Hình thức
                                        <select name="method" disabled={lost}>
                                            {methods.map((m) => (
                                                <option key={m}>{m}</option>
                                            ))}
                                        </select>
                                    </label>
                                </div>
                            </>
                        )}
                        {receipt && <label>
                            Lý do hủy
                            <input
                                name="note"
                                maxLength={240}
                                required={!!receipt}
                                pattern={receipt ? '.*\\S.*' : undefined}
                            />
                        </label>}
                        {error && <p role="alert">{error}</p>}
                        <footer>
                            <button className={secondaryButton} type="button" disabled={busy} onClick={() => (cancelling ? setCancelling(false) : onClose())}>
                                Quay lại
                            </button>
                            <button className={receipt ? dangerButton : primaryButton} disabled={busy || unavailable || (!receipt && !valid)}>
                                {receipt ? 'Xác nhận hủy' : lost ? 'Kiểm tra lại' : 'Xác nhận thu'}
                            </button>
                        </footer>
                    </>
                )}
            </form>
        </dialog>
    )
}
