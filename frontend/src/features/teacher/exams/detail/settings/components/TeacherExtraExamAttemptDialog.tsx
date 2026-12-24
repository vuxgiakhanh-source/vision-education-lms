import { primaryButton, secondaryButton } from '../../../../../../components/buttonClasses'
import { RotateCcw } from 'lucide-react'
import { DialogHead } from '../../../../../../components/DialogHead'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import type { ExamMonitorInfo, ExamMonitorStudent } from '../../../overview/services/publishedExamService'
import { examSettingsError, grantExtraExamAttempt } from '../services/teacherExamSettingsService'
import styles from './teacherExamSettingsClasses'

export function TeacherExtraExamAttemptDialog({ examId, exam, students, released = false, onClose, onComplete }: {
    examId: number
    released?: boolean
    exam: ExamMonitorInfo
    students: ExamMonitorStudent[]
    onClose: () => void
    onComplete: (message: string) => void
}) {
    const titleId = useId()
    const timingId = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const chooseStudent = useRef<HTMLSelectElement>(null)
    const submitting = useRef(false)
    const [selected, setSelected] = useState<ExamMonitorStudent | null>(null)
    const [minutes, setMinutes] = useState(String(exam.duration_minutes))
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const changed = selected !== null && !students.some(student =>
        student.student_id === selected.student_id && student.attempt_id === selected.attempt_id,
    )
    const canGrant = exam.state === 'open' || exam.state === 'ended'

    useEffect(() => {
        if (!dialog.current?.open) dialog.current?.showModal()
        chooseStudent.current?.focus()
    }, [])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!canGrant || changed || !selected?.attempt_id || submitting.current) return
        submitting.current = true
        setBusy(true)
        setError('')
        try {
            await grantExtraExamAttempt(examId, selected.student_id, {
                previousAttemptId: selected.attempt_id, minutes: Number(minutes),
            })
            dialog.current?.close()
            onComplete(`Đã cấp lượt thi mới cho ${selected.full_name}.`)
        } catch (failure) {
            setError(examSettingsError(failure))
        } finally {
            submitting.current = false
            setBusy(false)
        }
    }

    return (
        <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId} onClose={onClose}
            onCancel={event => { if (submitting.current) event.preventDefault() }}>
            <form onSubmit={event => void submit(event)}>
                <DialogHead icon={RotateCcw} title="Thêm lượt thi" id={titleId} flush busy={busy} />
                <p>Học sinh làm lại từ đầu. Lượt mới được dùng để tính kết quả.</p>
                <label>Học sinh
                    <select ref={chooseStudent} name="student" value={changed ? '' : selected?.attempt_id ?? ''}
                        required disabled={busy || !canGrant}
                        onChange={event => {
                            setSelected(students.find(student => student.attempt_id === Number(event.target.value)) ?? null)
                            setError('')
                        }}>
                        <option value="">Chọn học sinh đã kết thúc lượt thi</option>
                        {students.map(student => <option key={student.student_id} value={student.attempt_id ?? ''}>
                            {student.full_name}{student.class_name ? ` · ${student.class_name}` : ''}
                        </option>)}
                    </select>
                </label>
                <label>Số phút làm bài
                    <input name="minutes" type="number" min={1} max={240} step={1} required value={minutes}
                        aria-describedby={timingId} disabled={busy || !canGrant}
                        onChange={event => setMinutes(event.target.value)} />
                </label>
                <p id={timingId}>Thời gian bắt đầu tính ngay khi cô xác nhận.</p>
                {released ? <p role="alert" className={styles.error}>Kỳ thi đã công bố đáp án. Lượt mới dùng cùng đề, học sinh có thể đã xem đáp án.</p>
                    : exam.show_correct_answers && <p className={styles.preview}>Lượt mới dùng cùng đề. Học sinh có thể đã xem đáp án theo cài đặt của kỳ thi.</p>}
                {changed && <p role="alert" className={styles.error}>Lượt thi của học sinh đã thay đổi. Hãy chọn lại học sinh.</p>}
                {!canGrant && <p role="alert" className={styles.error}>Kỳ thi không còn cho phép cấp lượt mới.</p>}
                {error && <p role="alert" className={styles.error}>{error}</p>}
                <div className={styles.actions}>
                    <button type="button" className={secondaryButton} disabled={busy} onClick={() => dialog.current?.close()}>Quay lại</button>
                    <button type="submit" className={primaryButton} disabled={busy || !canGrant || !students.length}>
                        {busy ? 'Đang cấp lượt…' : 'Xác nhận cấp lượt'}
                    </button>
                </div>
            </form>
        </dialog>
    )
}
