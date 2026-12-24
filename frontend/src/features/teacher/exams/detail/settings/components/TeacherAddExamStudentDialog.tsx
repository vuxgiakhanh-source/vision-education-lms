import { primaryButton, secondaryButton } from '../../../../../../components/buttonClasses'
import { UserPlus } from 'lucide-react'
import { DialogHead } from '../../../../../../components/DialogHead'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { addExamStudent, examSettingsError, findAddableStudents, type AddableStudent } from '../services/teacherExamSettingsService'
import styles from './teacherExamSettingsClasses'

type StudentSearch = { results: AddableStudent[] } | { error: string }

export function TeacherAddExamStudentDialog({ examId, roomOpen, afterClose, defaultMinutes, onClose, onComplete }: {
    examId: number
    afterClose: boolean
    defaultMinutes: number
    roomOpen: boolean
    onClose: () => void
    onComplete: (message: string) => void
}) {
    const titleId = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const input = useRef<HTMLInputElement>(null)
    const submitting = useRef(false)
    const [minutes, setMinutes] = useState(String(Math.min(defaultMinutes, 240)))
    const [query, setQuery] = useState('')
    const [search, setSearch] = useState<{ term: string; value: StudentSearch } | null>(null)
    const [revision, setRevision] = useState(0)
    const [selected, setSelected] = useState<AddableStudent | null>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const term = query.trim()
    const currentSearch = search?.term === term ? search.value : null
    const searching = roomOpen && term.length >= 2

    useEffect(() => {
        const modal = dialog.current
        if (!modal) return
        if (!modal.open) modal.showModal()
        input.current?.focus()
    }, [])

    useEffect(() => {
        if (!searching) return
        const controller = new AbortController()
        const timer = window.setTimeout(() => {
            void findAddableStudents(examId, term, controller.signal).then(results => {
                if (!controller.signal.aborted) setSearch({ term, value: { results } })
            }).catch(failure => {
                if (!controller.signal.aborted) setSearch({ term, value: { error: examSettingsError(failure) } })
            })
        }, 250)
        return () => {
            window.clearTimeout(timer)
            controller.abort()
        }
    }, [examId, searching, term, revision])

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!roomOpen || !selected || submitting.current) return
        submitting.current = true
        setBusy(true)
        setError('')
        try {
            const result = await addExamStudent(examId, selected.student_id, afterClose ? Number(minutes) : undefined)
            dialog.current?.close()
            onComplete(result.added ? `Đã bổ sung ${result.full_name} vào kỳ thi.`
                : `${result.full_name} đã có trong danh sách dự thi.`)
        } catch (failure) {
            setError(examSettingsError(failure))
        } finally {
            submitting.current = false
            setBusy(false)
        }
    }

    return (
        <dialog ref={dialog} className={styles.dialog} aria-labelledby={titleId}
            onClose={onClose}
            onCancel={event => { if (submitting.current) event.preventDefault() }}>
            <form onSubmit={event => void submit(event)}>
                <DialogHead icon={UserPlus} title="Bổ sung học sinh dự thi" id={titleId} flush busy={busy} />
                {afterClose ? <>
                    <p>Phòng đã đóng. Lượt riêng tính từ khi cô xác nhận. Học sinh khác có thể đã xem đáp án.</p>
                    <label>Thời lượng lượt riêng (phút)
                        <input type="number" min={1} max={240} required value={minutes} disabled={busy}
                            onChange={event => setMinutes(event.target.value)} />
                    </label>
                </> : <p>Chọn tài khoản học sinh có sẵn. Hạn nộp của em vẫn nằm trong giờ đóng phòng.</p>}
                <label>Tìm học sinh theo tên hoặc số điện thoại
                    <input ref={input} type="search" value={query} maxLength={100} disabled={busy || !roomOpen}
                        onChange={event => {
                            const next = event.target.value
                            setQuery(next)
                            if (next.trim() === term) return
                            setSearch(null)
                            setSelected(null)
                            setError('')
                        }} />
                </label>
                {!roomOpen && <p role="alert" className={styles.error}>Phòng thi đã đóng hoặc bị hủy.</p>}
                {roomOpen && !searching && <p>Nhập ít nhất 2 ký tự để tìm.</p>}
                {searching && !currentSearch && <p role="status">Đang tìm học sinh…</p>}
                {searching && currentSearch && 'error' in currentSearch && <div>
                    <p role="alert" className={styles.error}>{currentSearch.error}</p>
                    <button type="button" className={styles.action} onClick={() => {
                        setSearch(null)
                        setRevision(value => value + 1)
                    }}>Thử lại</button>
                </div>}
                {searching && currentSearch && 'results' in currentSearch && (
                    currentSearch.results.length ? <fieldset className={styles.studentChoices} disabled={busy}>
                        <legend>Chọn học sinh</legend>
                        {currentSearch.results.map(student => <label key={student.student_id}>
                            <input type="radio" name="exam-student" checked={selected?.student_id === student.student_id}
                                onChange={() => { setSelected(student); setError('') }} />
                            <span>{student.full_name} · Khối {student.grade} · SĐT …{student.phone_last_four}</span>
                        </label>)}
                    </fieldset> : <p role="status">Không tìm thấy học sinh phù hợp chưa có tên trong kỳ thi.</p>
                )}
                {error && <p role="alert" className={styles.error}>{error}</p>}
                <div className={styles.actions}>
                    <button type="button" className={secondaryButton} disabled={busy} onClick={() => dialog.current?.close()}>Quay lại</button>
                    <button type="submit" className={primaryButton} disabled={busy || !roomOpen || !selected}>
                        {busy ? 'Đang bổ sung…' : 'Bổ sung học sinh'}
                    </button>
                </div>
            </form>
        </dialog>
    )
}
