import { useId, useRef, useState, useEffect } from 'react'
import { ChevronDown } from 'lucide-react'
import { money, period, showDate, type Balance } from '../finance'
import s from './TeacherLessonFees.module.css'

export function TeacherLessonFees({ student, month }: { student: Balance; month: string }) {
    const id = useId()
    const trigger = useRef<HTMLButtonElement>(null)
    const panel = useRef<HTMLDivElement>(null)
    const [open, setOpen] = useState(false)
    const lessons = student.lessons ?? []
    useEffect(() => {
        if (!open) return
        function dismiss(event: Event) {
            if (event.target instanceof Node && panel.current?.contains(event.target)) return
            panel.current?.hidePopover()
        }
        window.addEventListener('scroll', dismiss, true)
        window.addEventListener('resize', dismiss)
        return () => {
            window.removeEventListener('scroll', dismiss, true)
            window.removeEventListener('resize', dismiss)
        }
    }, [open])
    function position() {
        const box = panel.current
        const anchor = trigger.current
        if (!box || !anchor) return
        const visible = box.matches(':popover-open')
        setOpen(visible)
        if (!visible) return
        const rect = anchor.getBoundingClientRect()
        const left = Math.max(10, Math.min(rect.left - 26, window.innerWidth - box.offsetWidth - 10))
        const below = window.innerHeight - rect.bottom - 22
        const above = rect.top - 22
        const flip = below < Math.min(410, box.offsetHeight) && above > below
        box.style.maxHeight = Math.min(410, Math.max(flip ? above : below, 150)) + 'px'
        box.style.left = left + 'px'
        box.style.top = (flip ? rect.top - box.offsetHeight - 10 : rect.bottom + 10) + 'px'
        box.style.setProperty('--arrow', Math.max(20, Math.min(box.offsetWidth - 24, rect.left + rect.width / 2 - left)) + 'px')
        box.dataset.flip = String(flip)
    }
    if (!lessons.length) return <span>{student.manual ? 'Nhập tay' : '0 buổi'}</span>
    return <>
        <button ref={trigger} type="button" popoverTarget={id} className={s.toggle}
            aria-expanded={open} aria-label={lessons.length + ' buổi của ' + student.name}>
            {lessons.length} buổi <ChevronDown size={14}/>
        </button>
        <div id={id} popover="auto" className={s.panel} ref={panel} onToggle={position}
            role="region" aria-label={'Các buổi học của ' + student.name}>
            <div className={s.title}><b>{student.name}</b><span>Tháng {period(month)}</span></div>
            <div className={s.list}>
                {lessons.map(l => <div key={l.session_id} className={s.item}>
                    <div>
                        <b>{showDate(l.starts_at.slice(0, 10)).slice(0, 5)}</b>
                        <span> {l.starts_at.slice(11, 16)} – {l.ends_at.slice(11, 16)}</span>
                        <small>{l.classroom} · {l.topic}</small>
                        {l.original_day && <small>Bù cho {showDate(l.original_day)} · Lớp {l.original_class}</small>}
                    </div>
                    <div>
                        <b>{l.amount === null ? 'Thiếu giá' : l.amount ? money(l.amount) : 'Miễn phí'}</b>
                        {l.special && <small>Giá riêng</small>}
                        {l.original_day && <span className={s.makeup}>Học bù</span>}
                    </div>
                </div>)}
            </div>
            <div className={s.total}><span>{student.manual ? 'Khoản nhập tay' : lessons.length + ' buổi'}</span>
                <strong>{student.missing ? 'Thiếu đơn giá' : money(student.expected)}</strong></div>
        </div>
    </>
}
