import { summaryArrow } from '../../../../components/selectArrowClasses'
import { primaryButton, secondaryButton } from '../../../../components/buttonClasses'
import { DialogHead } from '../../../../components/DialogHead'
import { RetryButton } from '../../../../components/RetryButton'
import { DateInput } from '../../../../components/DateInput'
import { TeacherStudentSearch } from './TeacherStudentSearch'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { isAxiosError } from 'axios'
import { GraduationCap, Info, Pencil, Plus, Banknote } from 'lucide-react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { money, showDate } from '../finance'
import { readPrices, saveRate, type Prices, type Rate } from '../services/teacherTuitionService'
import s from '../teacherFinanceClasses'
import t from './teacherPricesClasses'

type Editor = { data: Prices; grade?: number; item?: Rate }
const filters = ['Tất cả', 'Học sinh', 'Buổi học']
const modes = { discount: 'Giảm số tiền mỗi buổi', fixed: 'Đặt giá riêng' }

function basePrice(data: Prices, grade: number, date: string) {
    // Server returns the newest effective dates first.
    return data.rates.find(r => r.scope === 'grade' && r.target === grade && r.starts_on <= date)
}

function payable(base: number | undefined, kind: Rate['kind'], value: number) {
    if (base === undefined) return 'Chưa có giá khối'
    const price = kind === 'fixed' ? value : kind === 'discount' ? base - value : Math.round(base * (100 - value) / 100)
    return price <= 0 ? 'Miễn phí' : money(Math.min(base, price))
}

function sessionName(row: Prices['sessions'][number]) {
    return [row.name, row.week && 'Buổi ' + row.week, showDate(row.day), row.time].filter(Boolean).join(' · ')
}

export function TeacherPrices({ navigation, today }: { navigation: ReactNode; today: string }) {
    const [data, setData] = useState<Prices>()
    const [editor, setEditor] = useState<Editor>()
    const [filter, setFilter] = useState(0)
    const [failed, setFailed] = useState(false)
    const [notice, setNotice] = useState('')
    const [reload, setReload] = useState(0)
    const revision = useLiveRevision(true, 'finance', 'directory', 'schedule', 'classes')
    useEffect(() => {
        const controller = new AbortController()
        readPrices(controller.signal).then(next => {
            if (!controller.signal.aborted) {
                setData(next)
                setFailed(false)
            }
        }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
        return () => controller.abort()
    }, [revision, reload])

    const rows = data?.rates.filter(r => r.scope !== 'grade' &&
        (!filter || r.scope === (filter === 1 ? 'student' : 'session'))) ?? []
    const students = new Map(data?.students.map(row => [row.id, row]))
    const sessions = new Map(data?.sessions.map(row => [row.id, row]))
    return <>
        <div className={s.toolbar}>{navigation}</div>
        {notice && <p className={s.notice} role="status">{notice}</p>}
        {failed ? <p role="alert" className={s.notice}>Chưa tải được đơn giá. <RetryButton onClick={() => setReload(n => n + 1)} /></p>
            : !data ? <p role="status">Đang tải đơn giá…</p> : <>
                <section className={t.panel}>
                    <h2>Đơn giá theo khối</h2>
                    <div className={t.grades}>
                        {[10, 11, 12].map(grade => {
                            const current = basePrice(data, grade, today)
                            const history = data.rates.filter(r => r.scope === 'grade' && r.target === grade)
                            return <div key={grade} data-grade={grade} className={t.grade}>
                                <div className={t.row}><b><GraduationCap size={20} aria-hidden="true" />Khối {grade}</b>
                                    <button onClick={() => setEditor({ data, grade })}><Pencil size={15} />{history.length ? 'Đổi giá' : 'Đặt giá'}</button>
                                </div>
                                <strong>{current ? <>{money(current.value)} <span>/ buổi</span></> : 'Chưa đặt giá'}</strong>
                                <small>{current ? 'Áp dụng từ ' + showDate(current.starts_on) : 'Chưa có giá áp dụng hôm nay'}</small>
                                {history.length > 0 && <details open={history.some(r => r.starts_on > today)}>
                                    <summary className={summaryArrow}>Các mức giá ({history.length})</summary>
                                    {history.map(r => <button key={r.id} onClick={() => setEditor({ data, grade, item: r })}>
                                        {showDate(r.starts_on)} · {money(r.value)} <Pencil size={13} />
                                    </button>)}
                                </details>}
                            </div>
                        })}
                    </div>
                </section>
                <section className={t.panel}>
                    <div className={t.group}><h2>Học phí riêng</h2>
                        <div className={t.filters}>{filters.map((name, i) =>
                            <button key={name} aria-pressed={filter === i} onClick={() => setFilter(i)}>{name}</button>)}</div>
                        <button className={t.primary} disabled={!data || failed} onClick={() => data && setEditor({ data })}>
                            <Plus size={18} />Thêm học phí riêng
                        </button>
                    </div>
                    <div className={t.head}><span>Áp dụng cho</span><span>Học phí / buổi</span><span>Thời gian</span></div>
                    {!rows.length && <p className={t.empty}>Chưa có học phí riêng.</p>}
                    {rows.map(r => {
                        const session = r.scope === 'session' ? sessions.get(r.target) : undefined
                        const student = r.scope === 'student' ? students.get(r.target) : undefined
                        const day = session?.day ?? (today < r.starts_on ? r.starts_on : r.ends_on && today > r.ends_on ? r.ends_on : today)
                        const base = basePrice(data, session?.grade ?? student?.grade ?? 0, day)
                        return <div key={r.id} className={t.line}>
                            <div><b>{session ? sessionName(session) : student ? student.name + ' · HS' + student.id : 'Không còn trong danh sách'}</b>
                                <small>{r.kind === 'fixed' ? 'Giá riêng ' + money(r.value) : 'Giảm ' + (r.kind === 'percent' ? r.value + '%' : money(r.value))}</small>
                            </div>
                            <b>{session && !session.active ? 'Đã hủy' : payable(base?.value, r.kind, r.value)}</b>
                            <span>{session ? 'Chỉ buổi này' : (r.ends_on ? showDate(r.starts_on) + ' – ' + showDate(r.ends_on) : 'Từ ' + showDate(r.starts_on))}</span>
                            <button disabled={!(student ?? session)?.active} onClick={() => setEditor({ data, item: r })}><Pencil size={15} />Sửa</button>
                        </div>
                    })}
                </section>
                <p className={t.info}><Info size={16} />Nếu có nhiều mức học phí, áp dụng mức thấp nhất cho mỗi buổi. Không cộng dồn.</p>
            </>}
        {editor && <PriceDialog {...editor} today={today} close={saved => {
            setEditor(undefined)
            if (saved) {
                setReload(n => n + 1)
                setNotice('Đã lưu học phí. Học phí tự tính sẽ cập nhật theo ngày áp dụng.')
            }
        }} />}
    </>
}

function PriceDialog({ data, grade, item, today, close }: Editor & { today: string; close: (saved: boolean) => void }) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => { ref.current?.showModal() }, [])
    const [scope, setScope] = useState<Rate['scope']>(item?.scope ?? (grade ? 'grade' : 'student'))
    const [id, setId] = useState(item?.target ?? grade ?? 0)
    const [kind, setKind] = useState<keyof typeof modes>(item?.kind === 'percent' ? 'fixed' : item?.kind ?? (grade ? 'fixed' : 'discount'))
    const [raw, setRaw] = useState(item?.kind === 'percent' ? '' : item?.value.toString() ?? '')
    const [start, setStart] = useState(item?.starts_on ?? today)
    const [end, setEnd] = useState(item?.ends_on ?? '')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const session = scope === 'session' ? data.sessions.find(s => s.id === id) : undefined
    const student = scope === 'student' ? data.students.find(s => s.id === id) : undefined
    const day = session?.day ?? start
    // Học phí riêng của học sinh: so với giá khối hôm nay, giống bảng ngoài. Đơn giá khối và buổi học theo đúng ngày của nó.
    const compareDay = student ? (today < start ? start : end && today > end ? end : today) : day
    const base = basePrice(data, grade ?? student?.grade ?? session?.grade ?? 0, compareDay)
    const value = Number(raw)
    const invalid = !raw || value > 100000000 || (!value && (grade || kind !== 'fixed'))
    const blocked = busy || !id || !!invalid || !day || (!session && !!end && end < day)
    const duplicate = grade && !item && data.rates.some(r => r.scope === 'grade' && r.target === grade && r.starts_on === day)
    return <dialog ref={ref} className={t.dialog} aria-labelledby="price-title"
        onCancel={event => { event.preventDefault(); if (!busy) close(false) }}>
        <form onSubmit={async event => {
            event.preventDefault()
            if (blocked || duplicate) return
            setBusy(true)
            setError('')
            try {
                await saveRate({ revision: data.revision, id: item?.id, scope, target: id, kind, value,
                    starts_on: day, ends_on: session ? day : end || null })
                close(true)
            } catch (err) {
                setBusy(false)
                const detail = isAxiosError(err) && err.response?.data?.detail
                setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được thay đổi. Hãy kiểm tra lại đơn giá.')
            }
        }}>
            <DialogHead icon={Banknote} title={grade ? 'Đơn giá khối ' + grade : (item ? 'Sửa' : 'Thêm') + ' học phí riêng'} id="price-title" flush busy={busy} onClose={() => close(false)} />
            <fieldset disabled={busy}>
                {!grade && <>
                    {!item && <div className={t.types}>{(['student', 'session'] as const).map(key =>
                        <button type="button" key={key} aria-pressed={scope === key} onClick={() => {
                            if (key !== scope) { setScope(key); setId(0); setError('') }
                        }}>{key === 'student' ? 'Học sinh' : 'Buổi học'}</button>)}</div>}
                    {!item && scope === 'student' ? <TeacherStudentSearch value={id} onChange={setId}
                        options={data.students.filter(s => s.active).map(s => ({
                            id: s.id, label: s.name + ' · HS' + s.id + ' · Khối ' + s.grade,
                        }))}/> : <label>{scope === 'student' ? 'Học sinh' : 'Buổi học'}
                        <select required disabled={!!item} value={id || ''} onChange={e => setId(Number(e.target.value))}>
                            <option value="">Chọn {scope === 'student' ? 'học sinh' : 'buổi học'}</option>
                            {scope === 'student' ? data.students.filter(s => s.active).map(s =>
                                <option key={s.id} value={s.id}>{s.name} · HS{s.id} · Khối {s.grade}</option>)
                                : data.sessions.filter(s => s.active).map(s =>
                                    <option key={s.id} value={s.id}>{sessionName(s)}</option>)}
                        </select>
                    </label>}
                    {item?.kind === 'percent' && <small>Mức cũ giảm {item.value}%. Nhập số tiền mới để thay thế cho khoảng ngày đã chọn.</small>}
                    <label>Hình thức
                        <select value={kind} onChange={e => { setKind(e.target.value as keyof typeof modes); setRaw('') }}>
                            {Object.entries(modes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                        </select>
                    </label>
                </>}
                <label>{grade ? 'Đơn giá mỗi buổi (đồng)' : kind === 'fixed' ? 'Học phí mỗi buổi (đồng)' : 'Mức giảm (đồng)'}
                    <input required inputMode="numeric" placeholder="Nhập số tiền"
                        value={raw && value.toLocaleString('vi-VN')} maxLength={13}
                        onChange={e => setRaw(e.target.value.replace(/\D/g, ''))} />
                </label>
                {raw && !!invalid && <small role="alert">Kiểm tra lại số tiền, tối đa 100 triệu đồng.</small>}
                {scope !== 'session' && <div className={t.row}>
                    <label>{grade ? 'Áp dụng từ ngày' : 'Từ ngày'}<DateInput label={grade ? 'Áp dụng từ ngày' : 'Từ ngày'} required min="2000-01-01" max="2100-12-31" value={start} onChange={setStart} /></label>
                    {!grade && <label>Đến ngày<DateInput label="Đến ngày" min={start} max="2100-12-31" value={end} onChange={setEnd} /></label>}
                </div>}
                {scope === 'student' && <small>Để trống ngày kết thúc nếu không giới hạn.</small>}
                <div className={t.hint}>
                    {grade ? <>{base && <>Giá từ ngày đã chọn là {money(base.value)}/buổi. </>}Áp dụng cho các lớp khối {grade}. Học phí tự tính sẽ cập nhật theo ngày áp dụng.</>
                        : <><div className={t.row}>Giá khối {student?.grade ?? session?.grade}{!!id && compareDay && ' ngày ' + showDate(compareDay)}<span>{base ? money(base.value) : id ? 'Chưa đặt giá' : '—'}</span></div>
                            <div className={t.row}><b>Học phí mỗi buổi</b><b>{!id || invalid ? '—' : payable(base?.value, kind, value)}</b></div></>}
                </div>
                {duplicate && <p role="alert">Ngày này đã có giá. Chọn ngày khác hoặc sửa trong Các mức giá.</p>}
                {error && <p role="alert">{error}</p>}
                <footer><button className={secondaryButton} type="button" onClick={() => close(false)}>Hủy</button>
                    <button className={primaryButton} disabled={blocked || !!duplicate}>{busy ? 'Đang lưu…' : grade ? 'Lưu đơn giá' : 'Lưu học phí riêng'}</button></footer>
            </fieldset>
        </form>
    </dialog>
}
