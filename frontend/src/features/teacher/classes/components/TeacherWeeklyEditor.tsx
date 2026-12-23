import { isAxiosError } from 'axios'
import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatDayMonthYear as date, scheduleHorizon } from '../../../../lib/date'
import { teachingShiftIds, teachingShifts, type TeachingSlot } from '../../sessions/types/teacherSessionTypes'
import { classWeekdays } from '../create/types/classSetup'
import {
    previewWeekly, readWeekly, saveWeekly, type WeeklyChange, type WeeklyResult, type WeeklyState,
} from '../overview/services/teacherClassesService'
import styles from '../create/components/TeacherCreateClassDialog.module.css'
import buttons from './TeacherClassesPage.module.css'
import ui from './TeacherWeeklyEditor.module.css'

function errorText(error: unknown) {
    const detail = isAxiosError(error) && error.response?.data?.detail
    return typeof detail === 'string' ? detail : 'Chưa xác nhận được lịch. Hãy mở lại để kiểm tra.'
}

function ScheduleDate({ min, value, onChange, disabled }: {
    min: string; value: string; onChange: (value: string) => void; disabled: boolean
}) {
    return <span className={ui.date}>
        <input type="date" required min={min} max={scheduleHorizon()} disabled={disabled}
            value={value} onChange={e => onChange(e.target.value)} />
        <span aria-hidden="true">{value ? date(value) : 'DD/MM/YYYY'}</span>
    </span>
}

type Props = {
    id: number
    slot?: TeachingSlot
    onClose: () => void
    onSaved: (message: string) => void
    onBusy: (value: boolean) => void
}

export function TeacherWeeklyEditor({ id, slot, onClose, onSaved, onBusy }: Props) {
    const [state, setState] = useState<WeeklyState>()
    const [draft, setDraft] = useState<WeeklyChange>()
    const [preview, setPreview] = useState<{ request: WeeklyChange; result?: WeeklyResult; error?: string }>()
    const [error, setError] = useState('')
    const saving = useRef(false)
    const requests = useRef(new Map<string, string>())
    const [busy, setBusy] = useState(false)
    const ready = draft?.first && draft.last && draft.first <= draft.last
    const checked = preview?.request === draft ? preview : undefined
    const plan = checked?.result
    const alert = error || checked?.error

    useEffect(() => {
        const controller = new AbortController()
        readWeekly(id, controller.signal).then(data => {
            if (controller.signal.aborted) return
            const end = data.end || data.slots.map(s => s.last).sort().at(-1) || ''
            const first = slot?.date ?? data.today
            setState(data)
            setDraft({
                revision: data.revision, mode: slot ? 'append' : 'edit', first, last: end >= first ? end : '',
                slots: slot ? [{ weekday: new Date(slot.date).getUTCDay(), shift: slot.shift }]
                    : data.slots.map(({ source, weekday, shift }) => ({ source, weekday, shift })),
            })
        }).catch(e => { if (!controller.signal.aborted) setError(errorText(e)) })
        return () => controller.abort()
    }, [id, slot])

    useEffect(() => {
        if (!draft || !ready) return
        const controller = new AbortController()
        const timer = setTimeout(() => {
            previewWeekly(id, draft, controller.signal).then(result => {
                if (!controller.signal.aborted) setPreview({ request: draft, result })
            }).catch(e => {
                if (!controller.signal.aborted) setPreview({ request: draft, error: errorText(e) })
            })
        }, 230)
        return () => { clearTimeout(timer); controller.abort() }
    }, [id, draft, ready])

    function update(fields: Partial<WeeklyChange>) {
        if (!draft || saving.current) return
        setError('')
        setDraft({ ...draft, ...fields })
    }

    async function save() {
        if (!draft || !plan?.details.length || saving.current) return
        saving.current = true
        setBusy(true)
        onBusy(true)
        try {
            const result = await saveWeekly(id, draft, requests.current)
            onSaved(slot ? `Đã thêm ${result.added} buổi học.` : 'Đã cập nhật lịch học hằng tuần.')
        } catch (e) {
            setError(errorText(e))
        } finally {
            saving.current = false
            setBusy(false)
            onBusy(false)
        }
    }

    const summary = plan && [plan.added && `Thêm ${plan.added}`, plan.moved && `dời ${plan.moved}`,
        plan.removed && `bỏ ${plan.removed}`].filter(Boolean).join(', ')
    const last = draft && <label>{slot ? 'Ngày kết thúc' : 'Đến hết ngày'}
        <ScheduleDate disabled={busy} min={draft.first} value={draft.last} onChange={last => update({ last })}/></label>
    return <>
        <div className={styles.fields} style={slot ? { paddingTop: 0 } : undefined}>
            {!state && !error && <p className={styles.help}>Đang tải lịch…</p>}
            {state && draft && (slot ? last : <>
                <section className={ui.panel}>
                    <div className={ui.line}><strong>Lịch hiện tại</strong><span className={ui.badge}>{state.slots.length} ca cố định</span></div>
                    {state.slots.map(s => <div key={s.source} className={ui.line}>
                        <b>{classWeekdays[s.weekday]} · {teachingShifts[s.shift].hours.join(' – ')}</b>
                        <span className={styles.help}>{s.count} buổi · {date(s.first)} – {date(s.last)}</span>
                    </div>)}
                    {!state.slots.length && <p className={styles.help}>Chưa có lịch cố định sắp tới.</p>}
                </section>
                <section className={ui.panel}>
                    <div className={ui.line}><strong>Chỉnh lịch học</strong>
                        <button type="button" disabled={busy || draft.slots.length >= 21} onClick={() => {
                            for (const shift of teachingShiftIds) for (const weekday of [1, 2, 3, 4, 5, 6, 0]) {
                                if (!draft.slots.some(s => s.weekday === weekday && s.shift === shift)) {
                                    update({ slots: [...draft.slots, { weekday, shift }] })
                                    return
                                }
                            }
                        }}><Plus size={16}/>Thêm lịch học</button>
                    </div>
                    <div className={styles.fieldGrid}>
                        <label>Áp dụng từ<ScheduleDate disabled={busy} min={state.today} value={draft.first} onChange={first => update({ first })}/></label>{last}
                    </div>
                    {draft.slots.map((s, i) => <div className={ui.row} key={s.source ?? i}>
                        <label>Thứ học<select disabled={busy} value={s.weekday}
                            onChange={e => update({ slots: draft.slots.map((v, j) => j === i ? { ...v, weekday: Number(e.target.value) } : v) })}>
                            {[1, 2, 3, 4, 5, 6, 0].map(d => <option key={d} value={d}>{classWeekdays[d]}</option>)}
                        </select></label>
                        <label>Ca học<select disabled={busy} value={s.shift}
                            onChange={e => update({ slots: draft.slots.map((v, j) => j === i ? { ...v, shift: e.target.value as TeachingSlot['shift'] } : v) })}>
                            {teachingShiftIds.map(k => <option key={k} value={k}>{teachingShifts[k].label.split(' · ')[0]} · {teachingShifts[k].hours.join(' – ')}</option>)}
                        </select></label>
                        <button type="button" aria-label={`Bỏ lịch ${i + 1}`} className={ui.remove} disabled={busy}
                            onClick={() => update({ slots: draft.slots.filter((_, j) => j !== i) })}><Trash2 size={16}/></button>
                    </div>)}
                    <p className={styles.help}>Giữ nguyên buổi lẻ, buổi bù, buổi dời riêng và lịch cũ chưa rõ tần suất ({state.exceptions} buổi).</p>
                </section>
            </>)}
            <div aria-live="polite" className={slot ? undefined : ui.panel}>
                {!slot && <div className={ui.line}><strong>Thay đổi dự kiến</strong>{plan && <b className={ui.ok}>Không trùng lịch</b>}</div>}
                {alert ? <p className={styles.error} role="alert">{alert}</p> : draft && !plan ?
                    <p className={styles.help}>{ready ? 'Đang kiểm tra lịch…' : 'Chọn khoảng ngày hợp lệ.'}</p> :
                    plan && draft && (summary ? <details>
                        <summary className={ui.summary}>{summary[0].toUpperCase() + summary.slice(1)} buổi{slot && ` · ${date(draft.first)} – ${date(draft.last)}`} · Xem chi tiết</summary>
                        <ul className={ui.list}>{plan.details.map(d => <li key={d}>{d}</li>)}</ul>
                    </details> : <p className={styles.help}>Chưa có thay đổi trong khoảng ngày này.</p>)}
                {!!plan?.renumbered && <p className={styles.help}>{plan.renumbered} buổi sẽ đổi số tuần theo thứ tự mới.</p>}
            </div>
            {!slot && <p className={ui.notice}>Sau khi lưu, học sinh và trợ giảng có lịch thay đổi sẽ nhận một thông báo tổng hợp.</p>}
        </div>
        <footer className={styles.dialogFooter}>
            <button type="button" disabled={busy} className={buttons.button} onClick={onClose}>Hủy</button>
            <button type="button" disabled={!plan?.details.length || busy || !!error} onClick={save}
                className={buttons.button + ' ' + buttons.primary}>
                {busy ? 'Đang lưu…' : !slot ? 'Lưu thay đổi' : plan?.added ? `Thêm ${plan.added} buổi` : 'Thêm buổi'}
            </button>
        </footer>
    </>
}
