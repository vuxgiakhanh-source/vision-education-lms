import { useEffect, useRef, useState } from 'react'
import { isAxiosError } from 'axios'
import { ArrowRight, ArrowRightLeft, BookOpenCheck, GraduationCap, Info, Pencil, Users } from 'lucide-react'
import { endTeacherClass, readEndPlan, type EndChoice, type EndClassResult, type EndPlan, type EndReason } from '../services/teacherClassesService'
import buttons from '../../components/TeacherClassesPage.module.css'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import s from './TeacherEndClass.module.css'

function errorMessage(error: unknown) {
    const detail = isAxiosError(error) && error.response?.data?.detail
    return typeof detail === 'string' ? detail : 'Không kết nối được máy chủ. Hãy thử lại.'
}

function parse(value: string): EndChoice {
    return value === 'finished' || value === 'unplaced' ? value : Number(value)
}

export function TeacherEndClass({ id, onBack, onBusy, onEnded }: {
    id: number
    onBack: () => void
    onBusy: (busy: boolean) => void
    onEnded: (result: EndClassResult) => void
}) {
    const [plan, setPlan] = useState<EndPlan>()
    const [reason, setReason] = useState<EndReason>('merge')
    const [target, setTarget] = useState<EndChoice>('unplaced')
    const [exceptions, setExceptions] = useState<Record<number, EndChoice>>({})
    const [editing, setEditing] = useState(false)
    const [review, setReview] = useState(false)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const saving = useRef(false)
    const title = useRef<HTMLHeadingElement>(null)
    useEffect(() => {
        const controller = new AbortController()
        readEndPlan(id, controller.signal).then(data => {
            if (controller.signal.aborted) return
            const available = data.targets.filter(t => t.capacity - t.students >= data.students.length)
            if (available.length === 1) setTarget(available[0].id)
            setPlan(data)
        }).catch(e => { if (!controller.signal.aborted) setError(errorMessage(e)) })
        return () => controller.abort()
    }, [id])
    useEffect(() => { title.current?.focus() }, [review, plan])

    if (!plan) return <div className={s.loading}>
        <h2 id="teacher-class-settings-title" role="status">{error || 'Đang tải danh sách lớp…'}</h2>
        <button className={buttons.button} onClick={onBack}>Quay lại</button>
    </div>

    const base = reason === 'merge' ? target : 'finished'
    const choices = plan.students.map(student => exceptions[student.id] ?? base)
    const counts = new Map<EndChoice, number>()
    for (const value of choices) counts.set(value, (counts.get(value) ?? 0) + 1)
    const destinations = plan.targets.filter(t => counts.has(t.id))
    const full = destinations.some(t => t.students + counts.get(t.id)! > t.capacity)
    const label = (value: EndChoice) => value === 'finished' ? 'Đã học xong' : value === 'unplaced'
        ? 'Chưa xếp lớp' : 'Chuyển sang ' + plan.targets.find(t => t.id === value)?.name
    const options = plan.targets.map(t => <option key={t.id} value={t.id} disabled={t.students >= t.capacity}>
        {t.name} · Khối {plan.grade} · {t.students}/{t.capacity} học sinh · Còn {Math.max(0, t.capacity - t.students)} chỗ
    </option>)

    async function save() {
        if (saving.current || !plan || full || !review) return
        saving.current = true
        setBusy(true)
        onBusy(true)
        setError('')
        try {
            onEnded(await endTeacherClass(id, plan, reason, choices))
        } catch (e) {
            setError(errorMessage(e))
        } finally {
            saving.current = false
            setBusy(false)
            onBusy(false)
        }
    }

    return <div className={s.layout}>
        <header className={styles.dialogHead}>
            <span className={styles.dialogIcon}><BookOpenCheck size={26} /></span>
            <div><h2 ref={title} tabIndex={-1} id="teacher-class-settings-title">{review ? 'Xác nhận kết thúc' : 'Kết thúc'} lớp {plan.name}</h2>
                <p>Khối {plan.grade} · {choices.length} học sinh</p></div>
        </header>
        <div className={s.body} key={String(review)}>
            {!review && <section><h3>Lý do kết thúc lớp</h3>
                <div className={s.reasons}>
                    <button aria-pressed={reason === 'merge'} onClick={() => setReason('merge')}>
                        <ArrowRightLeft size={18} /><span>Chuyển học sinh sang lớp khác<small>Gộp lớp hoặc sắp xếp lại lớp học.</small></span>
                    </button>
                    <button aria-pressed={reason === 'finished'} onClick={() => setReason('finished')}>
                        <GraduationCap size={19} /><span>Đã hoàn thành chương trình<small>Ghi nhận học sinh đã học xong.</small></span>
                    </button>
                </div>
            </section>}
            {choices.length > 0 && <section className={s.panel}>
                <div className={s.row}><h3>{review ? 'Kết quả phân lớp' : 'Học sinh sau khi kết thúc lớp'}</h3>
                    {!review && <button className={s.edit} aria-expanded={editing} onClick={() => setEditing(!editing)}>
                        <Pencil size={14} />{editing ? 'Thu gọn' : 'Điều chỉnh từng em'}</button>}
                </div>
                {!review && reason === 'merge' && <label className={s.bulk}>Lớp nhận học sinh
                    <select value={target} onChange={e => setTarget(parse(e.target.value))}>
                        <option value="unplaced">Chưa xếp lớp</option>{options}
                    </select>
                </label>}
                {[...counts].map(([value, count]) => <div className={s.summary} key={value}>
                    {value === 'finished' ? <GraduationCap size={18} /> : <Users size={17} />}{count} học sinh
                    <span data-kind={value}>{label(value)}</span>
                </div>)}
                {destinations.map(t => {
                    const total = t.students + counts.get(t.id)!
                    return <p key={t.id} className={total > t.capacity ? styles.error : s.note}>
                        Sĩ số {t.name} sau khi chuyển <strong>{total}/{t.capacity} học sinh</strong>
                        {total > t.capacity && ' · Vượt sĩ số, hãy điều chỉnh từng em.'}
                    </p>
                })}
                {counts.has('finished') && <p className={s.note}>Các em đã học xong vẫn đăng nhập, xem tài liệu và tự luyện được.</p>}
                {counts.has('unplaced') && <p className={s.note}>Các em chưa xếp lớp vẫn giữ tài khoản và có thể được xếp lớp sau.</p>}
                {!review && editing ? plan.students.map((student, i) => <label className={s.student} key={student.id}>
                    {student.name} · HS{student.id}
                    <select value={choices[i]} onChange={event => {
                        const next = { ...exceptions }
                        const value = parse(event.target.value)
                        if (value === base) delete next[student.id]
                        else next[student.id] = value
                        setExceptions(next)
                    }}>
                        <option value="finished">Đã học xong</option><option value="unplaced">Chưa xếp lớp</option>{options}
                    </select>
                </label>) : choices.some(v => v !== base) && <div className={s.note}>
                    <strong>Điều chỉnh riêng</strong>
                    {plan.students.map((student, i) => choices[i] !== base && <p key={student.id}>
                        {student.name} · HS{student.id} → {label(choices[i])}</p>)}
                </div>}
            </section>}
            <div className={s.info}><Info size={18} /><div>
                <strong>{plan.upcoming ? 'Sẽ hủy ' + plan.upcoming + ' buổi chưa học của ' + plan.name + '.' : 'Không còn buổi học sắp tới.'}</strong>
                <p>Giữ lại điểm số, lịch sử điểm danh và công nợ. Tài khoản học sinh vẫn hoạt động.</p>
            </div></div>
        </div>
        {error && <p role="alert" className={s.error}>{error}</p>}
        <footer className={styles.dialogFooter}>
            <span className={s.step}>{review ? 'Bước 2/2 · Xác nhận' : 'Bước 1/2 · Sắp xếp học sinh'}</span>
            <button className={buttons.button} disabled={busy} onClick={() => {
                setError('')
                if (review) setReview(false)
                else onBack()
            }}>{review ? 'Quay lại' : 'Hủy'}</button>
            {review ? <button key="confirm" className={s.confirm} disabled={busy || full} onClick={save}>
                {busy ? 'Đang lưu…' : 'Kết thúc lớp'}
            </button> : <button key="review" className={buttons.button + ' ' + buttons.primary} disabled={full} onClick={() => setReview(true)}>
                Xem lại <ArrowRight size={16} /></button>}
        </footer>
    </div>
}
