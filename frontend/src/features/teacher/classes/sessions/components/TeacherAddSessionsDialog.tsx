import { isAxiosError } from 'axios'
import { CalendarPlus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addCalendarDays, formatCenterDate, formatDayMonthYear, getSessionShift } from '../../../../../lib/date'
import buttons from '../../components/TeacherClassesPage.module.css'
import { readWeeklySchedule, TeacherWeeklyScheduleFields, type WeeklySlot } from '../../components/TeacherWeeklyScheduleFields'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import { addClassSessions } from '../../overview/services/teacherClassesService'

type Lesson = { date: string; startsAt: string }

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

/** Gợi ý nối tiếp: lấy các khung của 7 ngày học cuối, bắt đầu ngay sau buổi cuối. */
function suggestSchedule(lessons: Lesson[], today: string) {
    const last = lessons.reduce((latest, lesson) => lesson.date > latest ? lesson.date : latest, '')
    if (!last) return { minDate: today }
    const weekStart = addCalendarDays(last, -6)
    const slots = new Map<string, WeeklySlot>()
    for (const { date, startsAt } of lessons) {
        if (date < weekStart) continue
        const slot = { weekday: weekdayOf(date), shift: getSessionShift(startsAt) }
        slots.set(`${slot.weekday}:${slot.shift}`, slot)
    }
    const weeklySlots = [...slots.values()].sort((first, second) => (first.weekday || 7) - (second.weekday || 7))
    const minDate = last > today ? last : today
    let firstDate = addCalendarDays(minDate, 1)
    while (!weeklySlots.some(slot => slot.weekday === weekdayOf(firstDate))) firstDate = addCalendarDays(firstDate, 1)
    return { minDate, slots: weeklySlots, firstDate, last }
}

export function TeacherAddSessionsDialog({ classId, lessons, onClose, onAdded }: {
    classId: number
    lessons: Lesson[]
    onClose: () => void
    onAdded: (message: string) => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const saving = useRef(false)
    const [suggested] = useState(() => suggestSchedule(lessons, formatCenterDate(new Date())))
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')

    useEffect(() => { dialog.current?.showModal() }, [])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (saving.current) return
        const schedule = readWeeklySchedule(new FormData(event.currentTarget))
        if (typeof schedule === 'string') {
            setError(schedule)
            return
        }
        saving.current = true
        setBusy(true)
        setError('')
        try {
            const added = await addClassSessions(classId, schedule)
            dialog.current?.close()
            onAdded(added ? `Đã thêm ${added} buổi học.` : 'Các buổi này đã có trong lịch của lớp.')
        } catch (failure) {
            const detail = isAxiosError(failure) ? failure.response?.data?.detail : null
            setError(typeof detail === 'string' ? detail : 'Chưa xác nhận được kết quả. Bấm lại sẽ không tạo buổi trùng.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    return (
        <dialog ref={dialog} className={styles.dialog} aria-labelledby="teacher-add-sessions-title" onClose={onClose}
            onCancel={event => { if (saving.current) event.preventDefault() }}>
            <header className={styles.dialogHead}>
                <span className={styles.dialogIcon}><CalendarPlus size={26} aria-hidden="true" /></span>
                <div>
                    <h2 id="teacher-add-sessions-title">Thêm buổi học</h2>
                    <p>{suggested.last ? `Nối tiếp sau buổi cuối ngày ${formatDayMonthYear(suggested.last)}. Ngày kết thúc lớp tự lùi theo nếu cần.` : 'Lớp chưa có buổi học nào.'}</p>
                </div>
            </header>
            <form onSubmit={submit} onChange={() => setError('')}>
                <div className={styles.fields} inert={busy}>
                    <TeacherWeeklyScheduleFields minDate={suggested.minDate} slots={suggested.slots} firstDate={suggested.firstDate} onEdit={() => setError('')} />
                    {error && <p className={styles.error} role="alert">{error}</p>}
                </div>
                <footer className={styles.dialogFooter}>
                    <button type="button" disabled={busy} className={buttons.button} onClick={() => dialog.current?.close()}>Hủy</button>
                    <button type="submit" disabled={busy} className={`${buttons.button} ${buttons.primary}`}>{busy ? 'Đang thêm…' : 'Thêm buổi'}</button>
                </footer>
            </form>
        </dialog>
    )
}
