import { isAxiosError } from 'axios'
import { CalendarPlus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addCalendarDays, formatCenterDate, formatDayMonthYear } from '../../../../../lib/date'
import buttons from '../../components/TeacherClassesPage.module.css'
import { readWeeklySchedule, TeacherWeeklyScheduleFields, type WeeklySlot } from '../../components/TeacherWeeklyScheduleFields'
import styles from '../../create/components/TeacherCreateClassDialog.module.css'
import { addClassSessions, readWeekly } from '../../overview/services/teacherClassesService'

type Lesson = { date: string; startsAt: string }

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()

function suggestSchedule(lessons: Lesson[], today: string, weeklySlots: WeeklySlot[]) {
    const last = lessons.reduce((latest, lesson) => lesson.date > latest ? lesson.date : latest, '')
    if (!last || !weeklySlots.length) return { minDate: last > today ? last : today, last }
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
    const requests = useRef(new Map<string, string>())
    const [slots, setSlots] = useState<WeeklySlot[]>()
    useEffect(() => {
        const controller = new AbortController()
        readWeekly(classId, controller.signal).then(data => {
            if (!controller.signal.aborted) setSlots(data.slots)
        }).catch(() => { if (!controller.signal.aborted) setSlots([]) })
        return () => controller.abort()
    }, [classId])
    const suggested = suggestSchedule(lessons, formatCenterDate(new Date()), slots ?? [])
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
            const added = await addClassSessions(classId, schedule, requests.current)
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
                    {slots ? <TeacherWeeklyScheduleFields minDate={suggested.minDate} slots={suggested.slots} firstDate={suggested.firstDate} onEdit={() => setError('')} /> : <p>Đang tải lịch…</p>}
                    {error && <p className={styles.error} role="alert">{error}</p>}
                </div>
                <footer className={styles.dialogFooter}>
                    <button type="button" disabled={busy} className={buttons.button} onClick={() => dialog.current?.close()}>Hủy</button>
                    <button type="submit" disabled={busy || !slots} className={`${buttons.button} ${buttons.primary}`}>{busy ? 'Đang thêm…' : 'Thêm buổi'}</button>
                </footer>
            </form>
        </dialog>
    )
}
