import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { useEffect, useRef, useState } from 'react'
import { ReceiptText } from 'lucide-react'
import type { Row } from '../../students/studentRows'
import { money, period } from '../finance'
import type { Charge } from '../services/teacherTuitionService'
import s from '../teacherFinanceClasses'

type Props = {
    month: string
    students: Map<string, Row>
    charges: Map<string, Charge>
    busy: boolean
    unavailable: boolean
    error: string
    clearError: () => void
    onClose: () => void
    onSave: (student: Row, amount: number, charge?: Charge) => void
}

export function TeacherChargeDialog({
    month, students, charges, busy, unavailable, error, clearError, onClose, onSave,
}: Props) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => { ref.current?.showModal() }, [])
    const [draft, setDraft] = useState<{ id: string; original?: Charge; amount: string }>({ id: '', amount: '' })
    const { id, original, amount } = draft
    const student = students.get(id)
    const current = charges.get(id)
    const changed = original?.id !== current?.id || original?.amount !== current?.amount
    const value = Number(amount)
    const invalid = !/^\d+$/.test(amount) || value < 1 || value > 100_000_000
    const belowPaid = value < (current?.paid ?? 0)
    const blocked = busy || unavailable || !student?.profile?.studentId || changed || invalid || belowPaid || value === original?.amount

    function selectStudent(id: string) {
        const original = charges.get(id)
        setDraft({ id, original, amount: original?.amount.toString() ?? '' })
        clearError()
    }

    return (
        <dialog ref={ref} className={s.dialog} aria-labelledby="charge-title" onClose={onClose}
            onCancel={event => { if (busy) event.preventDefault() }}>
            <form onSubmit={event => {
                event.preventDefault()
                if (!blocked && student) onSave(student, value, original)
            }}>
                <DialogHead icon={ReceiptText} title={`Lập công nợ · ${period(month)}`} id="charge-title" flush busy={busy} />
                <label>Học sinh
                    <select className={s.chargeStudent} value={id} disabled={busy || unavailable}
                        onChange={event => selectStudent(event.target.value)}>
                        <option value="">{students.size ? 'Chọn học sinh' : 'Chưa có học sinh'}</option>
                        {Array.from(students.values()).map(row => (
                            <option key={row.id} value={row.id}>{row.name} · {row.id} · {row.group}</option>
                        ))}
                    </select>
                </label>
                {current && <p className={s.identity}>Phải thu {money(current.amount)} · Đã thu {money(current.paid)}</p>}
                <label>Số tiền phải thu (đồng)
                    <input inputMode="numeric" disabled={!student || busy || changed || unavailable} value={amount}
                        onChange={event => {
                            setDraft({ ...draft, amount: event.target.value })
                            clearError()
                        }} />
                </label>
                {unavailable ? <p role="alert">Chưa tải được dữ liệu. Đóng cửa sổ và thử lại.</p>
                    : id && !student ? <p role="alert">Học sinh không còn trong danh sách.</p>
                    : changed && !busy ? <p role="alert">Khoản phải thu đã thay đổi.{' '}
                        <button type="button" className={s.clear} onClick={() => selectStudent(id)}>Dùng số mới</button>
                    </p>
                    : error ? <p role="alert">{error}</p>
                    : amount && invalid ? <p role="alert">Nhập số nguyên từ 1 đến 100.000.000 đồng.</p>
                    : amount && belowPaid ? <p role="alert">Số phải thu không được thấp hơn số đã thu.</p>
                    : amount && <p>Còn thiếu sau khi lưu · {money(value - (current?.paid ?? 0))}</p>}
                <footer>
                    <button className={secondaryButton} type="button" disabled={busy} onClick={() => ref.current?.close()}>Hủy</button>
                    <button type="submit" className={primaryButton} disabled={blocked}>
                        {busy ? 'Đang lưu…' : original ? 'Lưu thay đổi' : 'Tạo khoản phải thu'}
                    </button>
                </footer>
            </form>
        </dialog>
    )
}
