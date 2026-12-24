import { dangerButton, primaryButton, secondaryButton } from '../../../../../../components/buttonClasses'
import { Settings } from 'lucide-react'
import { DialogHead } from '../../../../../../components/DialogHead'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatCenterDateTime, formatDayMonthYear } from '../../../../../../lib/date'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../../overview/services/publishedExamService'
import { applyExamSetting, examSettingsError, type ExamSettingAction } from '../services/teacherExamSettingsService'
import styles from './teacherExamSettingsClasses'

const titles: Record<ExamSettingAction, string> = {
    room: 'Gia hạn cả phòng', student: 'Gia hạn riêng', cancel: 'Hủy kỳ thi',
}
const completion: Record<ExamSettingAction, string> = {
    room: 'Đã gia hạn cả phòng.', student: 'Đã gia hạn lượt thi.', cancel: 'Đã hủy kỳ thi.',
}

export function TeacherExamSettingsDialog({ action, examId, exam, doing, serverNow, initialStudent, onClose, onComplete }: {
    action: ExamSettingAction
    examId: number
    exam: ExamMonitorInfo
    doing: ExamMonitorStudent[]
    serverNow: string
    initialStudent?: number
    onClose: () => void
    onComplete: (message: string) => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [roomDeadline] = useState(exam.closes_at)
    const active = doing.filter(student => Date.parse(student.deadline_at ?? '') > Date.parse(serverNow))
    const [targets] = useState(active)
    const [target, setTarget] = useState(() => targets.find(student => student.student_id === initialStudent)?.attempt_id ?? targets[0]?.attempt_id ?? null)
    const [minutes, setMinutes] = useState('5')
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    useEffect(() => {
        if (!dialog.current?.open) dialog.current?.showModal()
    }, [])

    const selected = targets.find(student => student.attempt_id === target)
    const current = active.find(student => student.attempt_id === target)
    const requiresMinutes = action !== 'cancel'
    const requiresStudent = action === 'student'
    const duration = Number(minutes)
    const validMinutes = Number.isInteger(duration) && duration >= 1 && duration <= 240
    const deadline = action === 'room' ? roomDeadline : selected?.deadline_at
    const deadlineAt = Date.parse(deadline ?? '')
    const newDeadline = Number.isFinite(deadlineAt) && validMinutes
        ? formatCenterDateTime(new Date(deadlineAt + duration * 60_000))
        : null
    const changed = exam.state === 'cancelled' || (action === 'room' && (exam.state !== 'open' || exam.closes_at !== roomDeadline))
        || (requiresStudent && (!current || current.deadline_at !== selected?.deadline_at))
    const valid = !changed && Boolean(reason.trim()) && (!requiresMinutes || Boolean(newDeadline))

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!valid || busy) return
        setBusy(true)
        setError('')
        try {
            const result = await applyExamSetting(examId, action, {
                reason: reason.trim(), minutes: duration, target,
            })
            const message = action === 'room' && result.extended_attempts != null
                ? `Đã dời giờ đóng phòng và gia hạn ${result.extended_attempts} lượt đang làm.`
                : completion[action]
            onComplete(message)
        } catch (failure) {
            setError(examSettingsError(failure))
        } finally {
            setBusy(false)
        }
    }

    return <dialog ref={dialog} className={styles.dialog} aria-labelledby="teacher-settings-dialog-title"
        onClose={onClose} onCancel={event => { if (busy) event.preventDefault() }}>
        <form onSubmit={event => void submit(event)}>
            <DialogHead icon={Settings} title={titles[action]} id="teacher-settings-dialog-title" flush busy={busy} />
            {requiresStudent && <label>Học sinh<select value={target ?? ''} required onChange={event => setTarget(Number(event.target.value) || null)}>
                {!targets.length && <option value="">Không có lượt phù hợp</option>}
                {targets.map(student => <option key={student.attempt_id} value={student.attempt_id ?? ''}>
                    {student.full_name}{student.class_name ? ` · ${student.class_name}` : ''}
                </option>)}
            </select></label>}
            {requiresMinutes && <label>Số phút gia hạn<input type="number" min={1} max={240} step={1} required
                value={minutes} aria-invalid={!validMinutes} aria-describedby={!validMinutes ? 'teacher-exam-minutes-error' : undefined}
                onChange={event => setMinutes(event.target.value)} />
                {!validMinutes && <span id="teacher-exam-minutes-error">Nhập số nguyên từ 1 đến 240 phút.</span>}
            </label>}
            {newDeadline && requiresMinutes && <p className={styles.preview}>
                {action === 'room' ? 'Giờ đóng mới' : 'Hạn nộp mới'} <strong>{formatDayMonthYear(newDeadline.slice(0, 10))} · {newDeadline.slice(11, 16)}</strong>
                {action === 'room' && ` · ${active.length} lượt đang làm`}
            </p>}
            {action === 'cancel' && <p>Kỳ thi sẽ ngừng nhận bài. Các bài đã nộp vẫn được lưu.</p>}
            <label>Lý do<textarea rows={2} maxLength={200} required value={reason} onChange={event => setReason(event.target.value)} /></label>
            {(error || changed) && <p role="alert" className={styles.error}>{error || 'Trạng thái đã thay đổi. Hãy đóng cửa sổ và mở lại.'}</p>}
            <div className={styles.actions}>
                <button type="button" className={secondaryButton} disabled={busy} onClick={() => dialog.current?.close()}>Quay lại</button>
                <button type="submit" className={action === 'cancel' ? dangerButton : primaryButton} disabled={busy || !valid}>
                    {busy ? 'Đang lưu…' : action === 'cancel' ? 'Xác nhận hủy kỳ thi' : 'Xác nhận'}
                </button>
            </div>
        </form>
    </dialog>
}
