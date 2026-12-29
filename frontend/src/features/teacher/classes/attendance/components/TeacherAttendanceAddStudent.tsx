import { UserPlus } from 'lucide-react'
import { DialogHead } from '../../../../../components/DialogHead'
import { isAxiosError } from 'axios'
import { useEffect, useId, useRef, useState } from 'react'
import { searchText } from '../../../../../lib/text'
import {
    addAttendanceStudent, getAttendanceAdditionCandidates, type AttendanceAdditionCandidate, type AttendanceAdditionOrigin,
} from '../services/teacherAttendanceService'

export function TeacherAttendanceAddStudent({ sessionId, upcoming, onClose, onAdded }: {
    sessionId: number
    upcoming: boolean
    onClose: () => void
    onAdded: () => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const search = useRef<HTMLInputElement>(null)
    const originControl = useRef<HTMLSelectElement>(null)
    const confirming = useRef<HTMLButtonElement>(null)
    const submitting = useRef(false)
    const titleId = useId()
    const [query, setQuery] = useState('')
    const [candidates, setCandidates] = useState<AttendanceAdditionCandidate[] | null>(null)
    const [selected, setSelected] = useState<AttendanceAdditionCandidate | null>(null)
    const [originId, setOriginId] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [reload, setReload] = useState(0)

    useEffect(() => { dialog.current?.showModal() }, [])
    useEffect(() => {
        const request = new AbortController()
        void getAttendanceAdditionCandidates(sessionId, request.signal).then(result => {
            if (!request.signal.aborted) setCandidates(result)
        }, () => {
            if (!request.signal.aborted) setError('Không tải được danh sách học sinh.')
        })
        return () => request.abort()
    }, [sessionId, reload])
    useEffect(() => {
        if (selected) (originControl.current ?? confirming.current)?.focus()
    }, [selected])

    function refresh() {
        setCandidates(null)
        setSelected(null)
        setReload(current => current + 1)
    }

    async function add(candidate: AttendanceAdditionCandidate, origin: AttendanceAdditionOrigin, acknowledged = false) {
        if (submitting.current) return
        setError('')
        submitting.current = true
        setBusy(true)
        try {
            await addAttendanceStudent(sessionId, candidate, origin, acknowledged)
            dialog.current?.close()
            onAdded()
        } catch (error) {
            const detail = isAxiosError<{ detail?: { message?: string } }>(error) ? error.response?.data.detail : undefined
            setError(detail?.message ?? 'Chưa xác nhận được kết quả. Đóng hộp thoại rồi xem lại danh sách.')
            refresh()
        } finally {
            submitting.current = false
            setBusy(false)
        }
    }

    function choose(candidate: AttendanceAdditionCandidate) {
        if (!candidate.origins.length) return
        if (candidate.origins.length === 1 && !candidate.attended_sessions.length) {
            void add(candidate, candidate.origins[0])
            return
        }
        setSelected(candidate)
        setOriginId(candidate.origins.length === 1 ? String(candidate.origins[0].original_session_id) : '')
    }

    function backToSearch() {
        setSelected(null)
        search.current?.focus()
    }

    const origin = selected?.origins.find(item => String(item.original_session_id) === originId)
    const hasWarning = Boolean(selected?.attended_sessions.length)
    const term = searchText(query.trim())
    const results = term ? (candidates ?? []).filter(candidate => searchText(candidate.full_name).includes(term)) : []

    return (
        <dialog ref={dialog} className="lesson-dialog attendance-student-dialog" aria-labelledby={titleId}
            onClose={onClose} onCancel={event => { if (submitting.current) event.preventDefault() }}>
            <DialogHead icon={UserPlus} title={upcoming ? 'Chuyển học sinh vào' : 'Thêm học sinh'} id={titleId} busy={busy} />
            <div className="dialog-body">
                <label className="attendance-live-target">
                    Tìm học sinh cùng khối
                    <span className="class-search"><input ref={search} autoFocus type="search" value={query}
                        readOnly={busy} onChange={event => { setQuery(event.target.value); setSelected(null) }} /></span>
                </label>
                {error && <p role="alert" className="attendance-live-error">{error}</p>}
                {!candidates && (error ? <button type="button" className="class-button" onClick={() => {
                    setError('')
                    refresh()
                }}>Tải lại danh sách</button> : <p role="status">Đang tải danh sách học sinh…</p>)}
                {candidates && term && !results.length && <p role="status">Không tìm thấy học sinh phù hợp.</p>}
                {!selected && results.length > 0 && <ul className="attendance-add-results">
                    {results.map(candidate => <li key={candidate.student_id}>
                        <button type="button" className="class-button attendance-add-option" disabled={busy || !candidate.origins.length}
                            onClick={() => choose(candidate)}>
                            <strong>{candidate.full_name}</strong>
                            <small>{candidate.origins.length > 1 ? `${candidate.origins.length} ca gốc cùng bài`
                                : candidate.origins[0]?.current_session_label ?? 'Không tìm thấy ca cùng bài'}</small>
                            {candidate.attended_sessions.length > 0 && <span className="attendance-tag" data-tone="warning">Đã học ca cùng kiến thức</span>}
                        </button>
                    </li>)}
                </ul>}
                {selected && selected.origins.length > 1 && <label className="attendance-live-target">
                    Chọn ca gốc của {selected.full_name}
                    <select ref={originControl} required className="attendance-control" value={originId} disabled={busy}
                        onChange={event => setOriginId(event.target.value)}>
                        <option value="" disabled>Chọn ca gốc</option>
                        {selected.origins.map(item => <option key={item.original_session_id} value={item.original_session_id}>
                            {item.original_session_label}{item.current_session_id !== item.original_session_id && ` (đang xếp ${item.current_session_label})`}
                        </option>)}
                    </select>
                </label>}
                {selected && hasWarning && <p role="status"><strong>{selected.full_name}</strong> đã được ghi Có mặt ở {selected.attended_sessions.map(session => session.label).join(', ')}.
                    {upcoming ? ' Cô vẫn muốn chuyển em vào buổi đang xem?' : ' Cô vẫn muốn thêm em vào buổi đang xem?'}</p>}
                {busy && <p role="status">{upcoming ? 'Đang chuyển học sinh…' : 'Đang thêm học sinh…'}</p>}
            </div>
            <footer className="dialog-footer">
                {selected ? <>
                    <button ref={confirming} type="button" className="class-button" disabled={busy} onClick={backToSearch}>Chọn lại</button>
                    <button type="button" className="class-button class-primary" disabled={busy || !origin}
                        onClick={() => { if (origin) void add(selected, origin, hasWarning) }}>{upcoming ? 'Chuyển vào buổi' : hasWarning ? 'Vẫn thêm' : 'Thêm vào buổi'}</button>
                </> : <button type="button" className="class-button" disabled={busy} onClick={() => dialog.current?.close()}>Đóng</button>}
            </footer>
        </dialog>
    )
}
