'use client'

import { useInputDialog } from '../../../../components/useInputDialog'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { formatCenterDate } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { directory } from '../../students/services/studentDirectoryService'
import { cancelReceipt, createCharge, postPayment, readLedger, updateCharge, type Charge, type Ledger, type Receipt } from '../services/teacherTuitionService'

const money = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' })
const input = 'rounded-md border border-[#b9cce5] px-2 py-1'
const button = 'rounded-md border border-[#b9cce5] px-3 py-1.5 font-semibold disabled:opacity-50'
const panel = 'min-w-0 rounded-xl border border-[#dfe8f5] bg-white p-4'

export function TeacherTuitionLedger() {
    const { ask, inputDialog } = useInputDialog()
    const [period, setPeriod] = useState(() => formatCenterDate(new Date()).slice(0, 7))
    const [receivedPeriod, setReceivedPeriod] = useState(period)
    const [students, setStudents] = useState<{ id: number; name: string }[]>([])
    const [studentsFailed, setStudentsFailed] = useState(false)
    const [data, setData] = useState<Ledger>()
    const [reload, setReload] = useState(0)
    const [loadingError, setLoadingError] = useState(false)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [selected, setSelected] = useState<Charge>()
    const paymentDialog = useRef<HTMLDialogElement>(null)
    const request = useRef<{ signature: string; key: string }>(null)
    const live = useLiveRevision(true, 'finance')
    const names = useLiveRevision(true, 'directory')

    useEffect(() => {
        const controller = new AbortController()
        directory(controller.signal).then(rows => {
            if (controller.signal.aborted) return
            setStudents(rows.flatMap(row => row.profile?.studentId == null ? [] : [{ id: row.profile.studentId, name: row.name }]))
            setStudentsFailed(false)
        }).catch(() => {
            if (!controller.signal.aborted) setStudentsFailed(true)
        })
        return () => controller.abort()
    }, [names, reload])

    useEffect(() => {
        const controller = new AbortController()
        readLedger(period, receivedPeriod, controller.signal).then(snapshot => {
            if (controller.signal.aborted) return
            setData(snapshot)
            setLoadingError(false)
        }).catch(() => {
            if (!controller.signal.aborted) setLoadingError(true)
        })
        return () => controller.abort()
    }, [period, receivedPeriod, reload, live, names])

    const totals = (data?.charges ?? []).reduce((acc, row) => ({
        expected: acc.expected + row.amount, paid: acc.paid + row.paid,
    }), { expected: 0, paid: 0 })
    const received = data?.receipts.filter(row => !row.cancelled_at).reduce((total, row) => total + row.amount, 0)

    async function write(action: () => Promise<void>) {
        if (busy) return false
        setBusy(true)
        setError('')
        try {
            await action()
            return true
        } catch (problem) {
            const detail = isAxiosError(problem) ? problem.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được thao tác. Kiểm tra dữ liệu và thử lại.')
            return false
        } finally {
            setBusy(false)
            setReload(n => n + 1)
        }
    }

    async function addCharge(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        const form = event.currentTarget
        const entry = new FormData(form)
        if (await write(() => createCharge(period, Number(entry.get('student')), Number(entry.get('amount'))))) form.reset()
    }

    async function submitPayment(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!selected) return
        const entry = new FormData(event.currentTarget)
        const amount = Number(entry.get('amount'))
        const received_on = String(entry.get('received_on'))
        const method = entry.get('method') === 'transfer' ? 'transfer' : 'cash'
        const signature = JSON.stringify([selected.id, amount, received_on, method])
        if (request.current?.signature !== signature) request.current = { signature, key: crypto.randomUUID() }
        const client_key = request.current.key
        if (await write(() => postPayment(selected.id, { amount, received_on, method, client_key }))) {
            request.current = null
            setReceivedPeriod(received_on.slice(0, 7))
            paymentDialog.current?.close()
        }
    }

    async function cancel(row: Receipt) {
        const reason = await ask({ title: 'Hủy phiếu thu · ' + row.student, label: 'Lý do hủy', maxLength: 250, danger: true, submit: 'Hủy phiếu' })
        if (reason?.trim()) await write(() => cancelReceipt(row, reason.trim()))
    }

    async function editCharge(row: Charge) {
        const entered = await ask({ title: 'Điều chỉnh học phí · ' + row.student, label: 'Số tiền phải thu (đồng)', initial: String(row.amount), max: 100000000, submit: 'Lưu thay đổi' })
        if (entered === null) return
        const amount = Number(entered)
        if (!Number.isInteger(amount) || amount <= 0 || amount > 100000000) {
            setError('Nhập số tiền nguyên từ 1 đến 100.000.000 đồng.')
            return
        }
        await write(() => updateCharge(row, amount))
    }

    async function exportLedger() {
        if (!data) return
        const { default: writeExcelFile } = await import('write-excel-file/browser')
        const sheets = [
            { sheet: 'Học phí', data: [['Học sinh', 'Kỳ', 'Phải thu', 'Đã thu', 'Còn thiếu'],
                ...data.charges.map(row => [row.student, period, row.amount, row.paid, row.amount - row.paid])] },
            { sheet: 'Lịch sử thu', data: [['Mã phiếu', 'Học sinh', 'Kỳ', 'Ngày thu', 'Số tiền', 'Hình thức', 'Trạng thái', 'Lý do hủy'],
                ...data.receipts.map(row => [row.id, row.student, row.period, row.received_on, row.amount,
                    row.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản', row.cancelled_at ? 'Đã hủy' : 'Đã thu', row.cancellation_reason ?? ''])] },
        ]
        await writeExcelFile(sheets).toFile('hoc-phi-' + period + '.xlsx')
    }

    return <main className="grid min-w-0 gap-4 p-3 text-[#18365b] sm:p-5">
        {inputDialog}
        <header className="flex flex-wrap items-center justify-between gap-2">
            <h1 className="text-2xl font-bold">Tài chính</h1>
            <button type="button" className={button} disabled={!data || loadingError} onClick={() => void exportLedger().catch(() => setError('Chưa xuất được Excel.'))}>Xuất Excel</button>
        </header>
        {!selected && error && <p role="alert">{error}</p>}
        {loadingError && <p role="alert">Chưa tải được sổ học phí. <button className={button} onClick={() => setReload(n => n + 1)}>Thử lại</button></p>}
        <section className={panel} aria-labelledby="tuition-charges">
            <h2 className="text-lg font-bold" id="tuition-charges">Thu học phí</h2>
            <label className="mt-2 block">Kỳ học phí{' '}<input className={input} type="month" min="2000-01" max="2100-12" value={period} onChange={event => {
                if (!event.target.value) return
                setData(undefined)
                setPeriod(event.target.value)
            }} /></label>
            <p className="mt-2">Phải thu {data ? money.format(totals.expected) : '—'} · Đã thu {data ? money.format(totals.paid) : '—'} · Còn thiếu {data ? money.format(totals.expected - totals.paid) : '—'}</p>
            {studentsFailed && <p role="alert">Chưa tải được danh sách học sinh. <button className={button} onClick={() => setReload(n => n + 1)}>Thử lại</button></p>}
            <form className="my-4 flex flex-wrap items-end gap-2" onSubmit={addCharge}>
                <label>Học sinh<br />
                    <select className={input + ' max-w-full'} name="student" required defaultValue="">
                        <option value="">Chọn học sinh</option>
                        {students.map(student => <option key={student.id} value={student.id}>{student.name} · HS{student.id}</option>)}
                    </select>
                </label>
                <label>Số tiền phải thu<br /><input name="amount" className={input + ' w-40'} type="number" min={1} max={100000000} required /></label>
                <button className={button} disabled={busy || !students.length}>Thêm khoản phải thu</button>
            </form>
            {!data ? <p role="status">Đang tải công nợ…</p> : !data.charges.length ? <p>Chưa có khoản phải thu trong kỳ.</p>
                : <ul className="divide-y divide-slate-200">{data.charges.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div><strong>{row.student} · HS{row.student_id}</strong><br />Còn thiếu {money.format(row.amount - row.paid)} trên {money.format(row.amount)}</div>
                    <div className="flex flex-wrap gap-2">
                    <button type="button" className={button} disabled={busy || loadingError} onClick={() => void editCharge(row)}>Sửa số phải thu</button>
                    <button type="button" className={button} disabled={row.paid >= row.amount || busy || loadingError} onClick={() => {
                        setError('')
                        setSelected(row)
                        paymentDialog.current?.showModal()
                    }}>Ghi phiếu thu</button>
                    </div>
                </li>)}</ul>}
        </section>
        <section className={panel} aria-labelledby="tuition-history">
            <h2 className="text-lg font-bold" id="tuition-history">Lịch sử thu</h2>
            <label className="mt-2 block">Tháng nhận tiền{' '}<input className={input} type="month" min="2000-01" max="2100-12" value={receivedPeriod} onChange={event => {
                if (!event.target.value) return
                setData(undefined)
                setReceivedPeriod(event.target.value)
            }} /></label>
            <p className="mt-2">Thực thu {received === undefined ? '—' : money.format(received)}</p>
            {data?.receipts.length === 0 && <p>Chưa có phiếu thu trong tháng.</p>}
            <ul className="divide-y divide-slate-200">{data?.receipts.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <details>
                    <summary>{row.received_on} · {row.student} · {money.format(row.amount)}{row.cancelled_at && ' · Đã hủy'}</summary>
                    <p className="break-all">Mã phiếu {row.id}</p>
                    <p>Kỳ {row.period.slice(0, 7)} · {row.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}</p>
                    {row.cancelled_at && <p>Lý do hủy {row.cancellation_reason}</p>}
                </details>
                {!row.cancelled_at && <button type="button" className={button} disabled={busy || loadingError} onClick={() => void cancel(row)}>Hủy phiếu</button>}
            </li>)}</ul>
        </section>
        <dialog ref={paymentDialog} aria-labelledby="tuition-payment-title" className="m-auto w-[min(94vw,28rem)] rounded-xl p-5 backdrop:bg-slate-900/40"
            onClose={() => { setSelected(undefined); setError('') }} onCancel={event => { if (busy) event.preventDefault() }}>
            {selected && <form className="grid gap-3" onSubmit={submitPayment} key={selected.id}>
                <h2 id="tuition-payment-title" className="text-lg font-bold">Ghi phiếu thu cho {selected.student}</h2>
                <label>Số tiền<br /><input className={input} name="amount" type="number" min={1} max={selected.amount - selected.paid} defaultValue={selected.amount - selected.paid} required disabled={busy} /></label>
                <label>Ngày nhận tiền<br /><input className={input} name="received_on" type="date" defaultValue={formatCenterDate(new Date())} max={formatCenterDate(new Date())} required disabled={busy} /></label>
                <label>Hình thức<br /><select className={input} name="method" disabled={busy}><option value="cash">Tiền mặt</option><option value="transfer">Chuyển khoản</option></select></label>
                {error && <p role="alert">{error}</p>}
                <div className="flex flex-wrap gap-2"><button className={button} disabled={busy}>Lưu phiếu thu</button>
                    <button className={button} type="button" disabled={busy} onClick={() => paymentDialog.current?.close()}>Đóng</button></div>
            </form>}
        </dialog>
    </main>
}
