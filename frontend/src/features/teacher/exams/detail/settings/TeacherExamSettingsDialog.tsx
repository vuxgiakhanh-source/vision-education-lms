import { useEffect, useRef, useState, type FormEvent } from 'react'
import { formatCenterDateTime, formatDayMonthYear } from '../../../../../lib/date'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../overview/publishedExamService'
import { applyExamSetting, examSettingsError, getLateExamSubmissions, type ExamSettingAction, type LateSubmission } from './teacherExamSettingsService'
import styles from './TeacherExamSettings.module.css'

const titles: Record<ExamSettingAction, string> = {
    room: 'Gia hạn cả phòng', student: 'Gia hạn riêng', force: 'Chốt bài',
    late: 'Duyệt bài đến muộn', cancel: 'Hủy kỳ thi',
}
const completion: Record<ExamSettingAction, string> = {
    room: 'Đã gia hạn cả phòng.', student: 'Đã gia hạn lượt thi.', force: 'Đã chốt bài.',
    late: 'Đã lưu quyết định cho bài đến muộn.', cancel: 'Đã hủy kỳ thi.',
}

export function TeacherExamSettingsDialog({ action, examId, exam, students, doing, serverNow, initialStudent, onClose, onComplete }: {
    action: ExamSettingAction
    examId: number
    exam: ExamMonitorInfo
    students: ExamMonitorStudent[]
    doing: ExamMonitorStudent[]
    serverNow: string
    initialStudent?: number
    onClose: () => void
    onComplete: (message: string) => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [roomDeadline] = useState(exam.closes_at)
    const [targets] = useState(() => doing.filter(student => action !== 'student' || Date.parse(student.deadline_at ?? '') > Date.parse(serverNow)))
    const [target, setTarget] = useState(() => targets.find(student => student.student_id === initialStudent)?.attempt_id ?? targets[0]?.attempt_id ?? null)
    const [minutes, setMinutes] = useState('5')
    const [reason, setReason] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [late, setLate] = useState<LateSubmission[] | 'failed' | null>(null)
    const [lateId, setLateId] = useState<number | null>(null)
    const [accept, setAccept] = useState(false)

    useEffect(() => {
        if (!dialog.current?.open) dialog.current?.showModal()
    }, [])

    useEffect(() => {
        if (action !== 'late') return
        const controller = new AbortController()
        void getLateExamSubmissions(examId, controller.signal).then(rows => {
            if (controller.signal.aborted) return
            const pending = rows.filter(row => row.decision === 'pending')
            setLate(pending)
            setLateId(pending[0]?.late_id ?? null)
        }).catch(() => {
            if (!controller.signal.aborted) setLate('failed')
        })
        return () => controller.abort()
    }, [action, examId])

    const selected = targets.find(student => student.attempt_id === target)
    const lateReason = Array.isArray(late) ? late.find(item => item.late_id === lateId)?.reason : null
    const current = doing.find(student => student.attempt_id === target)
    const requiresMinutes = action === 'room' || action === 'student'
    const requiresStudent = action === 'student' || action === 'force'
    const duration = Number(minutes)
    const validMinutes = Number.isInteger(duration) && duration >= 1 && duration <= 240
    const deadline = action === 'room' ? roomDeadline : selected?.deadline_at
    const deadlineAt = Date.parse(deadline ?? '')
    const newDeadline = Number.isFinite(deadlineAt) && validMinutes
        ? formatCenterDateTime(new Date(deadlineAt + duration * 60_000))
        : null
    const changed = exam.state === 'cancelled' || (action === 'room' && (exam.state !== 'open' || exam.closes_at !== roomDeadline))
        || (action === 'student' && current?.deadline_at !== selected?.deadline_at)
        || (requiresStudent && !current)
    const valid = !changed && Boolean(reason.trim()) && (!requiresMinutes || Boolean(newDeadline))
        && (action !== 'late' || lateId != null)

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!valid || busy) return
        setBusy(true)
        setError('')
        try {
            const result = await applyExamSetting(examId, action, {
                reason: reason.trim(), minutes: duration, target: action === 'late' ? lateId : target, accept,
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
            <h2 id="teacher-settings-dialog-title">{titles[action]}</h2>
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
                {action === 'room' && ` · ${doing.length} lượt đang làm`}
            </p>}
            {action === 'force' && <p>Hệ thống sẽ chốt theo đáp án đã đồng bộ của học sinh đã chọn.</p>}
            {action === 'cancel' && <p>Kỳ thi sẽ ngừng nhận bài. Các bài đã nộp vẫn được lưu.</p>}
            {action === 'late' && (late === null ? <p role="status">Đang tải bài đến muộn…</p> : late === 'failed' ? (
                <p role="alert" className={styles.error}>Chưa tải được bài đến muộn. Hãy mở lại cửa sổ để thử lại.</p>
            ) : !late.length ? (
                <p>Không có bài đến muộn cần duyệt.</p>
            ) : <>
                <label>Bài đến muộn<select value={lateId ?? ''} onChange={event => setLateId(Number(event.target.value))}>
                    {late.map(item => <option key={item.late_id} value={item.late_id}>
                        {students.find(student => student.student_id === item.student_id)?.full_name ?? `Học sinh #${item.student_id}`}
                        {' · '}{formatDayMonthYear(item.received_at.slice(0, 10))} {item.received_at.slice(11, 16)}
                    </option>)}
                </select></label>
                {lateReason && <p className={styles.preview}>{lateReason}</p>}
                <label>Quyết định<select value={String(accept)} onChange={event => setAccept(event.target.value === 'true')}>
                    <option value="false">Từ chối bản đến muộn</option><option value="true">Chấp nhận và chấm lại</option>
                </select></label>
            </>)}
            <label>Lý do<textarea rows={2} maxLength={200} required value={reason} onChange={event => setReason(event.target.value)} /></label>
            {(error || changed) && <p role="alert" className={styles.error}>{error || 'Trạng thái đã thay đổi. Hãy đóng cửa sổ và mở lại.'}</p>}
            <div className={styles.actions}>
                <button type="button" className={styles.action} disabled={busy} onClick={() => dialog.current?.close()}>Quay lại</button>
                <button type="submit" className={action === 'cancel' ? styles.danger : styles.primary} disabled={busy || !valid}>
                    {busy ? 'Đang lưu…' : action === 'cancel' ? 'Xác nhận hủy kỳ thi' : 'Xác nhận'}
                </button>
            </div>
        </form>
    </dialog>
}
