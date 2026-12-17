import { useEffect, useRef, useState, type FormEvent } from 'react'
import { scheduleChange, scheduleIssue } from '../schemas/examSchedule'
import type { ExamMonitorInfo } from '../../../overview/services/publishedExamService'
import { examSettingsError, updateExamSchedule } from '../services/teacherExamSettingsService'
import styles from './TeacherExamSettings.module.css'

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
            <h2 id="exam-schedule-title">Chỉnh lịch thi</h2>
            <label>Giờ mở phòng<input required type="datetime-local" value={start}
                onChange={e => setStart(e.target.value)} /></label>
            <label>Giờ đóng phòng<input required type="datetime-local" value={end}
                onChange={e => setEnd(e.target.value)} /></label>
            <label>Thời gian làm bài (phút)<input required type="number" min={1} step={1} value={minutes}
                onChange={e => setMinutes(e.target.value)} /></label>
            {(issue || error) && <p className={styles.error} role="alert">{issue || error}</p>}
            <div className={styles.actions}>
                <button type="button" disabled={busy} className={styles.action} onClick={onClose}>Hủy</button>
                <button disabled={!changed || !!issue || busy} className={styles.primary}>{busy ? 'Đang lưu…' : 'Lưu lịch thi'}</button>
            </div>
        </form>
    </dialog>
}
