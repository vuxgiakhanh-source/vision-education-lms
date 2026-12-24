import { primaryButton, secondaryButton } from '../../../../../../components/buttonClasses'
import { CalendarClock } from 'lucide-react'
import { DialogHead } from '../../../../../../components/DialogHead'
import { DateTimeInput } from '../../../../../../components/DateInput'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { scheduleChange, scheduleIssue } from '../schemas/examSchedule'
import type { ExamMonitorInfo } from '../../../overview/services/publishedExamService'
import { examSettingsError, updateExamSchedule } from '../services/teacherExamSettingsService'
import styles from './teacherExamSettingsClasses'

type Props = {
    examId: number; exam: ExamMonitorInfo; serverNow: string; blocked: string
    onClose: () => void; onComplete: (message: string) => void
}

export function TeacherExamScheduleDialog({ examId, exam, serverNow, blocked, onClose, onComplete }: Props) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [original] = useState(exam)
    const [start, setStart] = useState(original.opens_at.slice(0, 16))
    const [end, setEnd] = useState(original.closes_at.slice(0, 16))
    const [minutes, setMinutes] = useState(String(original.duration_minutes))
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    useEffect(() => { dialog.current?.showModal() }, [])

    const change = scheduleChange(original, start, end, minutes)
    const changed = change.opens_at !== original.opens_at || change.closes_at !== original.closes_at
        || change.duration_minutes !== original.duration_minutes
    const issue = blocked || scheduleIssue(change, exam, serverNow)

    async function save(event: FormEvent) {
        event.preventDefault()
        if (busy || issue || !changed) return
        setBusy(true)
        try {
            await updateExamSchedule(examId, change)
            onComplete('Đã cập nhật lịch thi.')
        } catch (e) { setError(examSettingsError(e)) }
        finally { setBusy(false) }
    }

    return <dialog ref={dialog} className={styles.dialog} aria-labelledby="exam-schedule-title"
        onClose={onClose} onCancel={e => { if (busy) e.preventDefault() }}>
        <form onSubmit={save} onChange={() => setError('')}>
            <DialogHead icon={CalendarClock} title="Chỉnh lịch thi" id="exam-schedule-title" flush busy={busy} onClose={onClose} />
            <label>Giờ mở phòng<DateTimeInput label="Giờ mở phòng" required value={start} onChange={setStart} /></label>
            <label>Giờ đóng phòng<DateTimeInput label="Giờ đóng phòng" required value={end} onChange={setEnd} /></label>
            <label>Thời gian làm bài (phút)<input required type="number" min={1} step={1} value={minutes}
                onChange={e => setMinutes(e.target.value)} /></label>
            {(issue || error) && <p className={styles.error} role="alert">{issue || error}</p>}
            <div className={styles.actions}>
                <button type="button" disabled={busy} className={secondaryButton} onClick={onClose}>Hủy</button>
                <button disabled={!changed || !!issue || busy} className={primaryButton}>{busy ? 'Đang lưu…' : 'Lưu lịch thi'}</button>
            </div>
        </form>
    </dialog>
}
