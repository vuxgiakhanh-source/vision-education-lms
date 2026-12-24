import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { DateInput } from '../../../../components/DateInput'
import { useEffect, useRef, useState } from 'react'
import { ReceiptText } from 'lucide-react'
import { randomUuid } from '../../../../lib/randomUuid'
import { money, period, type Balance } from '../finance'
import { readLedger, adjustSurplus, correctReceipt, type Charge, type Payment, type Receipt } from '../services/teacherTuitionService'
import { TeacherStudentSearch } from './TeacherStudentSearch'
import s from '../teacherFinanceClasses'
import t from './teacherAdjustmentClasses'

export type Adjustment = { student: Balance; month: string; receipt?: Receipt }
type Props = {
    groupOf: (id: number) => string | undefined; data: Adjustment; today: string; busy: boolean; error: string; close: () => void
    save: (action: () => Promise<void>, message: string) => void
}
const debt = (value: number) => value < 0 ? 'Thu thừa ' + money(-value) : money(value)

export function TeacherAdjustmentDialog({ data, groupOf, today, busy, error, close, save }: Props) {
    const { student, receipt, month } = data
    const [key] = useState(() => randomUuid())
    const dialog = useRef<HTMLDialogElement>(null)
    const [targetMonth, setMonth] = useState(month)
    const [uid, setUid] = useState(receipt?.student_id ?? 0)
    const [refund, setRefund] = useState(month === '2100-12')
    const excess = student.paid - student.expected
    const [amount, setAmount] = useState(receipt?.amount ?? excess)
    const [day, setDay] = useState(receipt?.received_on ?? today)
    const [method, setMethod] = useState<Payment['method']>(receipt?.method === 'cash' ? 'cash' : 'transfer')
    const [reason, setReason] = useState('')
    const [snapshot, setSnapshot] = useState<{ month: string; source?: Charge; rows: Charge[] }>()
    const [failed, setFailed] = useState('')
    const [year, mm] = month.split('-').map(Number)
    const next = new Date(Date.UTC(year, mm, 1)).toISOString().slice(0, 7)
    useEffect(() => { dialog.current?.showModal() }, [])
    useEffect(() => {
        if (!receipt || !targetMonth || targetMonth < '2000-01' || targetMonth > '2100-12') return
        const controller = new AbortController()
        const source = readLedger(month, month, controller.signal)
        Promise.all([source, month === targetMonth ? source : readLedger(targetMonth, targetMonth, controller.signal)])
            .then(([a, b]) => {
                if (!controller.signal.aborted) {
                    setFailed('')
                    setSnapshot({month: targetMonth, source: a.charges.find(c => c.id === receipt.charge_id), rows: b.charges})
                }
            }).catch(() => { if (!controller.signal.aborted) setFailed(targetMonth) })
        return () => controller.abort()
    }, [month, targetMonth, receipt])
    const preview = snapshot?.month === targetMonth && failed !== targetMonth ? snapshot : undefined
    const source = preview?.source
    const rows = preview?.rows ?? []
    const target = rows.find(c => c.student_id === uid)
    const same = uid === receipt?.student_id && month === targetMonth
    const unchanged = same && amount === receipt?.amount && day === receipt.received_on && method === receipt.method
    const insufficient = source && receipt && source.paid - receipt.amount + (same ? amount : 0) < 0
    const disabled = busy || !amount || amount > 100000000 || ((receipt || refund) && (!reason.trim() || !day)) ||
        (receipt ? !source || !target?.amount || target.missing || source.missing || unchanged || insufficient : amount > excess)
    const amountField = <label>{receipt ? 'Số tiền thực nhận' : refund ? 'Số tiền đã hoàn' : 'Số tiền chuyển'}
        <input inputMode="numeric" required value={amount ? amount.toLocaleString('vi-VN') : ''}
            onChange={e => setAmount(Number(e.target.value.replace(/\D/g, '').slice(0, 10)))}/>
    </label>
    const dateField = <label>{receipt ? 'Ngày nhận tiền' : 'Ngày hoàn'}
        <DateInput label={receipt ? 'Ngày nhận tiền' : 'Ngày hoàn'} min="2000-01-01" max={today} required value={day} onChange={setDay} />
    </label>
    const methodField = <label>{receipt ? 'Hình thức' : 'Hình thức hoàn'}
        <select value={method} onChange={e => setMethod(e.target.value as Payment['method'])}>
            <option value="transfer">Chuyển khoản</option><option value="cash">Tiền mặt</option>
        </select>
    </label>
    return <dialog ref={dialog} className={s.dialog + ' ' + t.modal} aria-labelledby="adjust-title"
        onCancel={e => { if (busy) e.preventDefault() }} onClose={close}>
        <form onSubmit={e => {
            e.preventDefault()
            if (disabled) return
            if (receipt) {
                if (!target || !source) return
                save(() => correctReceipt(receipt, source, target, targetMonth, {
                    amount, received_on: day, method, client_key: key,
                }, reason.trim()), 'Đã sửa phiếu. Phiếu gốc được giữ trong lịch sử.')
            } else {
                save(() => adjustSurplus({
                    student_id: Number(student.id.slice(2)), period: month + '-01', expected: student.expected,
                    previous_paid: student.paid, amount, client_key: key, kind: refund ? 'refund' : 'carry',
                    ...(refund ? { occurred_on: day, method, reason: reason.trim() } : {}),
                }), refund ? 'Đã ghi nhận hoàn ' + money(amount) : 'Đã chuyển ' + money(amount) + ' sang tháng ' + period(next))
            }
        }}>
            <DialogHead icon={ReceiptText} title={receipt ? 'Sửa phiếu thu' : 'Xử lý tiền dư'} id="adjust-title" flush busy={busy} onClose={close} />
            <div className={s.identity}><div className={t.line}><strong>{student.name} · {student.id}</strong>
                {receipt ? <b>{money(receipt.amount)}</b> : <b className={t.amber}>Dư {money(excess)}</b>}</div>
                <p>{student.group === 'Chưa xếp lớp' ? student.group : 'Lớp ' + student.group} · Tháng {period(month)}</p></div>
            <fieldset disabled={busy}>
                {receipt ? <>
                    <TeacherStudentSearch value={uid} onChange={setUid}
                        options={rows.map(r => ({id: r.student_id, label: r.student + ' · HS' + r.student_id + (groupOf(r.student_id) ? ' · Lớp ' + groupOf(r.student_id) : '')}))}/>
                    <div className={t.grid}><label>Tháng học phí
                        <span className={t.date} data-formatted={targetMonth && 'Tháng ' + period(targetMonth)}><input type="month" min="2000-01" max="2100-12" required value={targetMonth}
                            onChange={e => setMonth(e.target.value)}/></span></label>{amountField}
                        {dateField}{methodField}</div>
                </> : <>
                    <div><div className={t.line}>Đã thu<b>{money(student.paid)}</b></div>
                        <div className={t.line}>Học phí hiện tại<b>{money(student.expected)}</b></div></div>
                    <div className={t.choices}><b>Cách xử lý</b>
                        {month !== '2100-12' && <label><input type="radio" name="mode" checked={!refund} onChange={() => setRefund(false)}/>
                            <span>Trừ vào học phí tháng sau<p>Tháng {period(next)} · Chỉ áp dụng cho {student.name}</p></span></label>}
                        <label><input type="radio" name="mode" checked={refund} onChange={() => setRefund(true)}/>
                            <span>Ghi nhận đã hoàn tiền<p>Dùng sau khi cô đã trả tiền cho phụ huynh.</p></span></label></div>
                    {refund ? <><div className={t.grid}>{amountField}{dateField}</div>{methodField}</> : amountField}
                    {amount > excess && <p role="alert">Số tiền vượt quá số dư.</p>}
                </>}
                {(receipt || refund) && <label>{receipt ? 'Lý do sửa' : 'Lý do hoàn'}
                    <input required maxLength={250} value={reason} onChange={e => setReason(e.target.value)}/></label>}
            </fieldset>
            {receipt ? <div className={s.identity}>
                {!preview ? <p>{failed === targetMonth ? 'Chưa tải được học phí. Kiểm tra tháng và mở lại.' : 'Đang tải học phí…'}</p>
                    : !source || source.missing || target?.missing ? <p>Chưa đủ dữ liệu học phí.</p>
                    : !target?.amount ? <p>Chọn học sinh có học phí trong tháng này.</p>
                    : insufficient ? <p>Tiền đã chuyển tháng hoặc đã hoàn. Không thể sửa như vậy.</p>
                    : <>
                        <b>Số tiền còn thiếu sau khi sửa</b>
                        {!same && <div className={t.line}>{source.student} {month !== targetMonth && period(month)}
                            <b>{debt(source.amount - source.paid)} → {debt(source.amount - source.paid + receipt.amount)}</b></div>}
                        <div className={t.line}>{target.student} {month !== targetMonth && period(targetMonth)}
                            <b>{debt(target.amount - target.paid)} → {debt(target.amount - target.paid + (same ? receipt.amount : 0) - amount)}</b></div>
                        <p>{amount === receipt.amount ? 'Tổng thực thu giữ nguyên.' : 'Thay đổi thực thu ' + money(amount - receipt.amount) + '.'} Phiếu cũ được lưu trong lịch sử.</p>
                    </>}
            </div> : refund ? <p>Chỉ ghi sổ. Hệ thống không thực hiện chuyển khoản.</p>
                : <div className={s.identity}>Tháng {period(next)} sẽ được trừ tối đa {money(amount)}. Khoản này không tính thêm vào doanh thu.</div>}
            {error && <p role="alert">{error}</p>}
            <footer><button className={secondaryButton} type="button" disabled={busy} onClick={close}>{receipt ? 'Quay lại' : 'Để sau'}</button>
                <button className={primaryButton} disabled={!!disabled}>{receipt ? 'Xác nhận sửa phiếu' : refund ? 'Xác nhận đã hoàn' : 'Chuyển sang tháng ' + next.slice(5)}</button></footer>
        </form>
    </dialog>
}
