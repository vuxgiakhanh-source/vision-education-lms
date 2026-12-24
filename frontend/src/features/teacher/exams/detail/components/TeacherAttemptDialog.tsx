import { primaryButton, secondaryButton } from '../../../../../components/buttonClasses'
import { ClipboardList } from 'lucide-react'
import { DialogHead } from '../../../../../components/DialogHead'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatDayMonthYear } from '../../../../../lib/date'
import { applyAttemptAction, type AttemptAction } from '../services/teacherAttemptService'
import { examSettingsError } from '../settings/services/teacherExamSettingsService'
import styles from '../settings/components/teacherExamSettingsClasses'

const prompts = {
    'force-submit': ['Nộp hộ', 'Hệ thống sẽ chốt và chấm những đáp án đã đồng bộ. Phần còn trên máy học sinh chưa được tính.'],
    reopen: ['Mở lại lượt thi', 'Học sinh tiếp tục với đáp án đã lưu. Điểm và biên nhận cũ được gỡ cho đến khi nộp lại. Thời gian tính từ lúc xác nhận.'],
    accept: ['Chấp nhận bản muộn', 'Bản muộn sẽ thay bài chính thức và được chấm lại. Mã biên nhận giữ nguyên.'],
    reject: ['Từ chối bản muộn', 'Giữ nguyên bài và điểm chính thức. Quyết định này không thể đổi lại.'],
}

type Props = {
    examId: number
    action: AttemptAction
    changed: boolean
    onClose: () => void
    onComplete: (message: string) => void
    onRefresh: () => void
    /** Kỳ thi đã công bố đáp án: mở lại vẫn được, nhưng phải cảnh báo cô (người dùng chốt 24/12/2026). */
    answersReleased?: boolean
}

export function TeacherAttemptDialog({ examId, action, changed, onClose, onComplete, onRefresh, answersReleased = false }: Props) {
    const dialog = useRef<HTMLDialogElement>(null)
    const submitting = useRef(false)
    const [reason, setReason] = useState('')
    const [minutes, setMinutes] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [title, explanation] = prompts[action.kind]
    const duration = Number(minutes)
    const valid = !changed && !!reason.trim() && (action.kind !== 'reopen' ||
        (Number.isInteger(duration) && duration >= 1 && duration <= 240))

    useEffect(() => { dialog.current?.showModal() }, [])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (submitting.current || !valid) return
        submitting.current = true
        setBusy(true)
        setError('')
        try {
            const result = await applyAttemptAction(examId, action, reason.trim(), duration)
            const deadline = result.deadline_at
            const detail = deadline ? ` Hạn mới ${deadline.slice(11, 16)} ngày ${formatDayMonthYear(deadline.slice(0, 10))}.`
                : result.receipt_code ? ` Biên nhận ${result.receipt_code}.` : ''
            onComplete(`${title} thành công · ${action.name}.${detail}`)
        } catch (failure) {
            setError(examSettingsError(failure))
            onRefresh()
        } finally {
            submitting.current = false
            setBusy(false)
        }
    }

    return <dialog ref={dialog} className={styles.dialog} aria-labelledby="attempt-action-title"
        onClose={onClose} onCancel={event => { if (busy) event.preventDefault() }}>
        <form onSubmit={submit}>
            <DialogHead icon={ClipboardList} title={title} id="attempt-action-title" flush busy={busy} onClose={onClose} />
            <strong>{action.name}</strong>
            {'item' in action && <p>Lượt {action.item.attempt_no} · Bản chính {action.item.official_count} câu · Bản muộn {action.item.late_count} câu · Khác {action.item.changed_count} câu</p>}
            <p>{explanation}</p>
            {action.kind === 'reopen' && answersReleased && <p role="alert" className={styles.error}>
                Kỳ thi đã công bố đáp án. Học sinh có thể đã xem đáp án trước khi làm tiếp.
            </p>}
            {action.kind === 'reopen' && <label>Thời gian làm tiếp (1–240 phút)
                <input type="number" min={1} max={240} required disabled={busy} value={minutes} onChange={e => setMinutes(e.target.value)} />
            </label>}
            <label>Lý do<textarea required maxLength={200} rows={2} disabled={busy} value={reason} onChange={e => setReason(e.target.value)} /></label>
            {(changed || error) && <p role="alert" className={styles.error}>{changed ? 'Dữ liệu đã thay đổi. Hãy đóng và kiểm tra lại.' : error}</p>}
            <div className={styles.actions}>
                <button type="button" className={secondaryButton} disabled={busy} onClick={onClose}>Quay lại</button>
                <button type="submit" className={primaryButton} disabled={!valid || busy}>{busy ? 'Đang lưu…' : 'Xác nhận'}</button>
            </div>
        </form>
    </dialog>
}
