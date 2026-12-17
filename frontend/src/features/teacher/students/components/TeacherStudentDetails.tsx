import { useEffect, useRef, useState, type FormEvent } from 'react'
import { isAxiosError } from 'axios'
import { getStudentDetails, saveStudentDetails, type StudentDetails } from '../services/studentProfileService'

type Props = {
    studentId: number
    focusNote: boolean
    onRefresh?: () => void
}

export function TeacherStudentDetails({ studentId, focusNote, onRefresh }: Props) {
    const [original, setOriginal] = useState<StudentDetails>()
    const [draft, setDraft] = useState<StudentDetails>()
    const [message, setMessage] = useState('')
    const [error, setError] = useState('')
    const [conflict, setConflict] = useState(false)
    const [loading, setLoading] = useState(true)
    const [retry, setRetry] = useState(0)
    const [busy, setBusy] = useState(false)
    const saving = useRef(false)
    const note = useRef<HTMLTextAreaElement>(null)

    useEffect(() => {
        const controller = new AbortController()
        getStudentDetails(studentId, controller.signal).then(data => {
            if (controller.signal.aborted) return
            setOriginal(data)
            setDraft(data)
            setConflict(false)
            setError('')
        }).catch(() => {
            if (!controller.signal.aborted) setError('Không tải được hồ sơ. Vui lòng thử lại.')
        }).finally(() => {
            if (!controller.signal.aborted) setLoading(false)
        })
        return () => controller.abort()
    }, [studentId, retry])

    useEffect(() => {
        if (!loading && focusNote) note.current?.focus()
    }, [loading, focusNote])

    function reload() {
        setLoading(true)
        setRetry(value => value + 1)
        onRefresh?.()
    }

    if (!draft || !original) {
        return loading ? <p className="profile-panel-copy">Đang tải thông tin…</p> :
            <p className="profile-panel-copy" role="alert">{error} <button className="underline" onClick={reload}>Thử lại</button></p>
    }

    function change(values: Partial<StudentDetails>) {
        setDraft(current => current && { ...current, ...values })
        setMessage('')
        if (!conflict) setError('')
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!draft || !original || saving.current || conflict || loading) return
        const data = {
            ...draft,
            full_name: draft.full_name.trim(),
            school_name: draft.school_name?.trim() || null,
            teacher_note: draft.teacher_note?.trim() || null,
        }
        if (!data.full_name) return setError('Vui lòng nhập họ và tên.')
        if (original.school_name && !data.school_name) return setError('Vui lòng nhập tên trường.')
        saving.current = true
        setBusy(true)
        setError('')
        setMessage('')
        try {
            const saved = await saveStudentDetails(studentId, data)
            setOriginal(saved)
            setDraft(saved)
            setMessage('Đã lưu thông tin học sinh.')
            onRefresh?.()
        } catch (err) {
            const response = isAxiosError<{ detail?: unknown }>(err) ? err.response : undefined
            setConflict(response?.status === 409)
            const detail = response?.data?.detail
            setError(typeof detail === 'string' ? detail : 'Không lưu được thông tin. Kiểm tra lại dữ liệu và thử lại.')
        } finally {
            saving.current = false
            setBusy(false)
        }
    }

    return (
        <form className="student-details" onSubmit={submit}>
            <fieldset disabled={busy || loading}>
                <label>Họ và tên
                    <input required maxLength={255} value={draft.full_name} onChange={e => change({ full_name: e.target.value })} />
                </label>
                <label>Trường học
                    <input required={!!original.school_name} maxLength={255} value={draft.school_name ?? ''}
                        onChange={e => change({ school_name: e.target.value || null })} />
                </label>
                <div className="student-details-pair">
                    <label>Ngày sinh
                        <input type="date" min="1000-01-01" value={draft.date_of_birth ?? ''}
                            onChange={e => change({ date_of_birth: e.target.value || null })} />
                    </label>
                    <label>SĐT phụ huynh
                        <input type="tel" inputMode="numeric" pattern="0[0-9]{9}" maxLength={10}
                            title="Nhập 10 chữ số bắt đầu bằng 0" value={draft.parent_phone ?? ''}
                            onChange={e => change({ parent_phone: e.target.value || null })} />
                    </label>
                </div>
                <label>Ghi chú của giáo viên
                    <textarea ref={note} rows={3} maxLength={2000} value={draft.teacher_note ?? ''}
                        onChange={e => change({ teacher_note: e.target.value || null })} />
                </label>
            </fieldset>
            {error && <p role="alert" className="profile-account-error">{error}</p>}
            {message && <p role="status">{message}</p>}
            <div className="student-details-actions">
                {conflict ? <button type="button" disabled={loading} onClick={reload}>Bỏ bản sửa và tải lại</button> : <>
                    <button type="button" disabled={busy || draft === original}
                        onClick={() => { setDraft(original); setError(''); setMessage('') }}>Hủy thay đổi</button>
                    <button type="submit" disabled={busy || draft === original}>{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
                </>}
            </div>
        </form>
    )
}
