import { summaryArrow } from '../../../../components/selectArrowClasses'
import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { RetryButton } from '../../../../components/RetryButton'
import { DateInput } from '../../../../components/DateInput'
import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { CalendarDays, CalendarCheck, Clock3, Coins, Download, Eye, Lock, Pencil, Users, Wallet } from 'lucide-react'
import { saveWorkbook } from '../../../../lib/workbook'
import { money, moneyDigits, moneyField, period, showDate } from '../finance'
import {
    decideWork, lockAssistant, lockInfo, payroll, recordPayment, saveSalary,
    type Lesson, type LockInfo, type Person, type Report,
} from '../services/teacherPayrollService'
import s from './teacherPayrollClasses'

type Panel = { mode: 'rate'; person?: Person } | { mode: 'detail'; person: Person } | { mode: 'lock'; person: Person } |
    { mode: 'pending' } | { mode: 'work'; lesson: Lesson } |
    { mode: 'payment'; person: Person; undo: boolean; fromDetail: boolean }
type Save = (request: () => Promise<unknown>) => void
const day = (lesson: Lesson) => lesson.starts_at.slice(0, 10)
const due = (p: Person) => Math.max(0, p.amount - p.paid)
const canPay = (p: Person) => !p.missing_rates && due(p) > 0
function status(p: Person) {
    if (p.missing_rates) return 'Thiếu đơn giá'
    if (p.paid > p.amount) return 'Trả dư ' + money(p.paid - p.amount)
    if (!p.amount) return 'Chưa có công'
    return !due(p) ? 'Đã thanh toán' : p.paid ? 'Còn ' + money(due(p)) : 'Chưa thanh toán'
}
function unit(p: Person) {
    const values = new Set(p.lessons.map(l => l.amount))
    if (p.missing_rates || !p.count) return null
    return values.size > 1 ? 'Nhiều mức' : p.lessons[0].amount!
}
function unitText(p: Person) {
    const value = unit(p)
    return typeof value === 'number' ? money(value) : value ?? '—'
}
async function download(data: Report, people: Person[]) {
    const sum = (value: (p: Person) => number) => people.reduce((total, p) => total + value(p), 0)
    const amount = (label: string) => ({ label: label + ' (đ)', width: 17, kind: 'money' as const })
    await saveWorkbook('Lương trợ giảng - ' + data.month, [{
        name: 'Lương trợ giảng',
        columns: [{ label: 'Kỳ lương', width: 12 }, { label: 'Trợ giảng', width: 30 }, { label: 'Số buổi', width: 12, kind: 'number' },
            amount('Đơn giá'), amount('Tạm tính'), amount('Đã trả'), amount('Còn lại'), { label: 'Trạng thái', width: 26 }],
        rows: people.map(p => [period(data.month), p.name, p.count, unit(p) ?? '—', p.amount, p.paid, due(p), status(p)]),
        total: ['Tổng cộng', people.length + ' trợ giảng', sum(p => p.count), null, sum(p => p.amount), sum(p => p.paid), sum(due),
            data.pending.length ? data.pending.length + ' buổi chờ xác nhận' : null],
    }])
}

export function TeacherPayroll({ today }: { today: string }) {
    const [month, setMonth] = useState(today.slice(0, 7))
    const [report, setReport] = useState<Report>()
    const [reload, setReload] = useState(0)
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    const [panel, setPanel] = useState<Panel>()
    const dialog = useRef<HTMLDialogElement>(null)
    const cancelPayment = useRef<HTMLButtonElement>(null)
    const saving = useRef(false)
    useEffect(() => {
        const controller = new AbortController()
        payroll(month, controller.signal).then(r => {
            if (!controller.signal.aborted) setReport(r)
        }).catch(() => {
            if (!controller.signal.aborted) setError('Chưa tải được bảng lương.')
        })
        return () => controller.abort()
    }, [month, reload])
    useEffect(() => {
        if (panel && !dialog.current?.open) dialog.current?.showModal()
        if (panel?.mode === 'payment') cancelPayment.current?.focus()
    }, [panel])
    function refresh() {
        setPanel(undefined)
        setError('')
        setReport(undefined)
        setReload(n => n + 1)
    }
    async function save(request: () => Promise<unknown>) {
        if (saving.current) return
        saving.current = true
        setBusy(true)
        setError('')
        try {
            await request()
            refresh()
        } catch (err) {
            const detail = isAxiosError(err) && err.response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả. Hãy tải lại bảng lương.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }
    const warning = error && <p className={s.warning} role="alert">{error} <RetryButton onClick={refresh}>Tải lại</RetryButton></p>
    if (!report) return warning || <p role="status">Đang tải bảng lương…</p>
    const people = report.assistants
    const unpaid = people.reduce((sum, p) => sum + due(p), 0)
    const pending = report.pending.length
    const missing = people.some(p => p.missing_rates > 0)
    const stats = [
        ['Số trợ giảng', people.length, Users, 'blue'],
        ['Đã tính công', report.completed + ' buổi', CalendarCheck, 'green'],
        ['Tổng lương tạm tính', missing ? 'Thiếu đơn giá' : money(report.subtotal), Wallet, 'purple'],
        ['Chờ xác nhận', pending + ' buổi', Clock3, pending ? 'orange' : 'green'],
        ['Chưa thanh toán', missing ? 'Chưa xác định' : money(unpaid), Coins, 'orange'],
    ] as const
    const person = panel?.mode === 'detail' ? panel.person : undefined
    function payment(p: Person, undo: boolean) {
        if (saving.current) return
        setPanel({ mode: 'payment', person: p, undo, fromDetail: panel?.mode === 'detail' })
    }
    function dismiss() {
        if (saving.current) return
        setError('')
        setPanel(panel?.mode === 'payment' && panel.fromDetail ? { mode: 'detail', person: panel.person } : undefined)
    }
    return <section className={s.root}>
        <div className={s.stats}>
            {stats.map(([title, value, Icon, color]) => {
                const content = <><span><Icon size={22}/></span><div>{title}<strong>{value}</strong></div></>
                return title === 'Chờ xác nhận'
                    ? <button key={title} className={s[color]} onClick={() => setPanel({ mode: 'pending' })}>{content}</button>
                    : <div key={title} className={s[color]}>{content}</div>
            })}
        </div>
        <div className={s.card}>
            <div className={s.bar}>
                <h2><Users size={21}/> Bảng lương trợ giảng</h2>
                <label className={s.month}><CalendarDays size={17}/> Tháng {period(month)}
                <input type="month" aria-label="Tháng tính lương" min="2000-01" max="2100-12" value={month}
                    onChange={e => {
                        if (e.target.value && e.target.validity.valid && e.target.value !== month) {
                            setMonth(e.target.value)
                            refresh()
                        }
                    }}/></label>
                <button onClick={() => setPanel({ mode: 'rate' })}><Pencil/> Mức lương chung</button>
                <button className={s.primary} onClick={() => download(report, people).catch(() => setError('Không thể xuất bảng lương.'))}>
                    <Download/> Xuất bảng lương</button>
            </div>
            {!panel && warning}
            {missing && <p className={s.warning}>Chọn mức lương có hiệu lực vào ngày dạy để tính đủ các buổi.</p>}
            <div className={s.row + ' ' + s.head}><span>Trợ giảng</span><span>Số buổi</span><span>Đơn giá / buổi</span>
                <span>Thành tiền</span><span>Trạng thái</span><span>Thao tác</span></div>
            {people.map(p => {
                const words = p.name.trim().split(/\s+/)
                const initials = (words[0].charAt(0) + (words.length > 1 ? words.at(-1)!.charAt(0) : '')).toLocaleUpperCase('vi')
                return <div className={s.row} key={p.id}>
                    <strong className={s.name}><span aria-hidden="true">{initials}</span>{p.name}</strong>
                    <span>{p.count} buổi</span>
                    <span>{unitText(p)}{p.lessons.some(l => l.personal) && <small>Có mức riêng</small>}</span>
                    <strong>{p.missing_rates ? '—' : money(p.amount)}</strong>
                    <span className={s.pill} data-paid={p.amount > 0 && !p.missing_rates && p.paid === p.amount}>{status(p)}</span>
                    <div className={s.actions}>
                        <button aria-label={'Chi tiết ' + p.name} onClick={() => setPanel({ mode: 'detail', person: p })}><Eye/></button>
                        <button aria-label={'Chỉnh lương ' + p.name} onClick={() => setPanel({ mode: 'rate', person: p })}><Pencil/></button>
                        {canPay(p) && <button type="button" className={s.primary} disabled={busy}
                            aria-label={'Trả lương cho ' + p.name} onClick={() => payment(p, false)}>Trả lương</button>}
                    </div>
                </div>
            })}
            {!people.length && <p>Chưa có trợ giảng trong tháng này.</p>}
        </div>
        {panel && <dialog ref={dialog} className={s.dialog} aria-labelledby="payroll-title" onCancel={e => {
            e.preventDefault()
            dismiss()
        }}>
            <DialogHead icon={Users} title={panel.mode === 'payment' ? 'Xác nhận cập nhật lương' : panel.mode === 'lock' ? 'Khóa tài khoản · ' + panel.person.name : person?.name ?? (panel.mode === 'rate' ?
                panel.person ? 'Chỉnh lương trợ giảng' : 'Mức lương chung' :
                panel.mode === 'work' ? 'Xác nhận công' : 'Chờ xác nhận')} id="payroll-title" flush busy={busy} onClose={dismiss} />
            <fieldset disabled={busy} className="mt-4">
                {panel.mode === 'payment' && <>
                    <p className="font-semibold">{panel.person.name} · Tháng {period(month)}</p>
                    <p>{panel.undo ? <>Hủy ghi nhận toàn bộ số tiền đã trả là <strong>{money(panel.person.paid)}</strong>?</>
                        : panel.person.paid > panel.person.amount
                            ? <>Đã thu lại hoặc khấu trừ <strong>{money(panel.person.paid - panel.person.amount)}</strong> trả dư? Số đã trả sẽ giảm từ {money(panel.person.paid)} xuống <strong>{money(panel.person.amount)}</strong>.</>
                            : <>Ghi nhận đã trả thêm <strong>{money(due(panel.person))}</strong>?</>}</p>
                    <p className="text-sm text-[#557099]">Thao tác này chỉ cập nhật sổ lương, không chuyển tiền.</p>
                    <div className="flex flex-wrap justify-end gap-2">
                        <button className={secondaryButton} ref={cancelPayment} type="button" onClick={dismiss}>Hủy</button>
                        <button type="button" className={primaryButton} onClick={() => void save(() => recordPayment(panel.person, month, panel.undo))}>
                            {busy ? 'Đang lưu…' : 'Xác nhận'}
                        </button>
                    </div>
                </>}
                {panel.mode === 'rate' && <RateEditor person={panel.person} report={report} today={today} save={save}/>}
                {panel.mode === 'work' && <WorkEditor lesson={panel.lesson} report={report} save={save}/>}
                {panel.mode === 'lock' && <LockEditor person={panel.person} month={today.slice(0, 7)} save={save}
                    back={() => { setError(''); setPanel({ mode: 'detail', person: panel.person }) }}/>}
                {panel.mode === 'pending' && !pending && <p>Tháng {period(month)} không có buổi chờ xác nhận.</p>}
                {person && <p>Tháng {period(month)} · {person.count} buổi · Đã trả {money(person.paid)}</p>}
                {(panel.mode === 'pending' ? [...report.pending, ...report.excluded] : person?.lessons ?? []).map(l =>
                    <button className={s.lesson} key={l.session_id} onClick={() => setPanel({ mode: 'work', lesson: l })}>
                        <span>{l.name} · {showDate(day(l))} · {l.starts_at.slice(11,16)}<small>{l.reason}</small></span>
                        {l.issue === 'locked' ? 'Tài khoản bị khóa' : l.issue ? 'Chưa phân công' :
                            l.amount === undefined ? 'Đã bỏ công' : l.amount ? money(l.amount) : 'Thiếu đơn giá'} <Pencil/>
                    </button>)}
                {person && <>
                    {!!person.paid && <button onClick={() => payment(person, true)}>Hủy ghi nhận đã trả</button>}
                    {canPay(person) && <button className={s.primary} onClick={() => payment(person, false)}>
                        Ghi nhận đã trả {money(due(person))}</button>}
                    {!person.missing_rates && person.paid > person.amount && <button onClick={() => payment(person, false)}>
                        Điều chỉnh phần trả dư {money(person.paid - person.amount)}</button>}
                    {person.active ? <details className="mt-3 border-t border-[#dbe6f8] pt-3">
                        <summary className={summaryArrow}>Quản lý tài khoản</summary>
                        <button type="button" className={s.lock} onClick={() => setPanel({ mode: 'lock', person })}>
                            <Lock/> Khóa tài khoản</button>
                    </details> : <p className={s.note}>Tài khoản đã khóa. Chỉ admin mở khóa lại được.</p>}
                </>}
            </fieldset>
            {warning}
        </dialog>}
    </section>
}

function LockEditor({ person, month, save, back }: { person: Person; month: string; save: Save; back: () => void }) {
    const [info, setInfo] = useState<LockInfo | null>()
    useEffect(() => {
        const controller = new AbortController()
        lockInfo(person.id, controller.signal).then(data => { if (!controller.signal.aborted) setInfo(data) })
            .catch(() => { if (!controller.signal.aborted) setInfo(null) })
        return () => controller.abort()
    }, [person.id])
    if (info === undefined) return <p role="status">Đang kiểm tra việc đang giao…</p>
    if (info === null) return <p className={s.warning} role="alert">Chưa tải được thông tin trợ giảng. <button type="button" onClick={back}>Quay lại</button></p>
    if (!info.active) return <p className={s.note}>Tài khoản đã khóa. Chỉ admin mở khóa lại được.</p>
    return <>
        <p>{info.name} sẽ bị đăng xuất khỏi mọi thiết bị và không đăng nhập được nữa. Chỉ admin mở khóa lại được.</p>
        <p>Bảng lương tháng {period(month)} vẫn có {info.name} để trả nốt công. Từ tháng sau không còn hiện.</p>
        {(info.classes.length > 0 || info.upcoming > 0) && <div className={s.warning} role="note">
            <p>Khóa không tự gỡ việc đang giao. {info.name} đang {info.classes.length > 0 && <>phụ trách {info.classes.map((c, i) =>
                <span key={c.id}>{i > 0 && ', '}<a href={'/teacher-classes#lop-hoc/db-' + c.id}>{c.name}</a></span>)}</>}
                {info.classes.length > 0 && info.upcoming > 0 && ' và '}{info.upcoming > 0 && <>giữ {info.upcoming} buổi sắp tới</>}.</p>
            <p>Sau khi khóa, hãy đổi trợ giảng phụ trách ở Cài đặt lớp và phân công lại các buổi này.</p>
        </div>}
        <div className={s.lockActions}>
            <button type="button" onClick={back}>Quay lại</button>
            <button type="button" className={s.lock} onClick={() => save(() => lockAssistant(info, person.id))}><Lock/> Khóa tài khoản</button>
        </div>
    </>
}

function WorkEditor({ lesson, report, save }: { lesson: Lesson; report: Report; save: Save }) {
    const [who, setWho] = useState('')
    const [reason, setReason] = useState('')
    return <form onSubmit={e => {
        e.preventDefault()
        if (who && reason.trim()) save(() => decideWork(lesson, who === 'skip' ? null : Number(who), reason.trim()))
    }}>
        <strong>{lesson.name} · {showDate(day(lesson))} · {lesson.starts_at.slice(11,16)}</strong>
        <label>Người thực dạy<select value={who} required onChange={e => setWho(e.target.value)}>
            <option value="">Chọn trợ giảng</option>
            {report.assistants.map(p => <option value={p.id} key={p.id}>{p.name} · #{p.id}{!p.active && ' (đã khóa)'}</option>)}
            <option value="skip">Bỏ công</option>
        </select></label>
        <label>Lý do<input value={reason} required maxLength={250} onChange={e => setReason(e.target.value)}/></label>
        <button className={s.primary} disabled={!who || !reason.trim()}>{who === 'skip' ? 'Bỏ công' : 'Xác nhận công'}</button>
    </form>
}

function RateEditor({ person, report, today, save }: { person?: Person; report: Report; today: string; save: Save }) {
    const rates = person?.rates ?? report.rates
    const [start, setStart] = useState(rates.length && report.month === today.slice(0,7) ? today : report.month + '-01')
    const current = rates.filter(r => r.starts_on <= start).at(-1)
    const existing = current?.starts_on === start ? current : undefined
    const [draft, setDraft] = useState<{ amount: string; end: string; common: boolean }>()
    const { amount, end, common } = draft ?? {
        amount: String(current?.amount ?? ''), end: existing?.ends_on ?? '',
        common: !!person && !!current && (!current.amount || !!current.ends_on && current.ends_on < start),
    }
    const next = rates.find(r => r.starts_on > start)
    const base = report.rates.filter(r => r.starts_on <= start).at(-1)?.amount
    const preview = person?.lessons.map(l => {
        if (day(l) < start || next && day(l) >= next.starts_on) return l.amount
        return common || end && day(l) > end ? l.common : Number(amount)
    })
    const total = preview?.reduce<number>((sum, value) => sum + (value ?? 0), 0) ?? 0
    function select(date: string) {
        setStart(date)
        setDraft(undefined)
    }
    return <form onSubmit={e => {
        e.preventDefault()
        save(() => saveSalary({ starts_on: start, version: existing?.version ?? 0, amount: common ? null : Number(amount),
            ...(person ? { ends_on: common || !end ? null : end } : {}) }, person))
    }}>
        {person && <>
            <strong>{person.name} · {base ? 'Mức chung ' + money(base) + '/buổi' : 'Chưa có mức chung'}</strong>
            <div className={s.actions}>{['Dùng mức chung', 'Đặt mức riêng'].map((text, i) =>
                <button type="button" key={text} aria-pressed={common === (i === 0)}
                    onClick={() => setDraft({ common: i === 0, amount, end })}>{text}</button>)}</div>
        </>}
        {!common && <label>Tiền mỗi buổi (đồng)<input type="text" inputMode="numeric" autoComplete="off" required value={moneyField(amount)}
            onChange={e => {
                const digits = moneyDigits(e.target.value)
                e.target.setCustomValidity(digits && (Number(digits) < 1 || Number(digits) > 100000000) ? 'Nhập từ 1 đến 100.000.000 đồng.' : '')
                setDraft({ common, amount: digits, end })
            }}/></label>}
        <label>Từ ngày<DateInput label="Từ ngày" required min="2000-01-01" max="2100-12-31" value={start} onChange={day => {
            setDraft({ common, end, amount })
            setStart(day)
        }} /></label>
        {person && !common && <label>Đến ngày (tùy chọn)<DateInput label="Đến ngày" min={start} max="2100-12-31" value={end}
            onChange={day => setDraft({ common, amount, end: day })} /></label>}
        {next && <small>Từ {showDate(next.starts_on)} sẽ áp dụng mốc lương kế tiếp.</small>}
        {person && preview && <strong>Tháng {period(report.month)} · {person.count} buổi · {preview.every(Boolean)
            ? money(total) + (!person.missing_rates && total !== person.amount ? ' (' + (total > person.amount ? '+' : '') + money(total - person.amount) + ')' : '')
            : 'Chưa đủ đơn giá'}</strong>}
        {existing && <small>Bạn đang sửa mức đã lưu ngày {showDate(start)}. Các buổi liên quan sẽ được tính lại.</small>}
        <button className={s.primary}>Lưu mức lương</button>
        {!!rates.length && <details><summary className={summaryArrow}>Các mốc lương ({rates.length})</summary>
            {rates.slice().reverse().map(r => <button className={s.lesson} type="button" key={r.starts_on} onClick={() => select(r.starts_on)}>
                {showDate(r.starts_on)}{r.ends_on && ' – ' + showDate(r.ends_on)} · {r.amount ? money(r.amount) : 'Mức chung'} <Pencil/>
            </button>)}</details>}
    </form>
}
