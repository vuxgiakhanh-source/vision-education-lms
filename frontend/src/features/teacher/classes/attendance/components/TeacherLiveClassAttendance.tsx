import { isAxiosError } from 'axios'
import { CalendarDays, UserPlus, Users } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatLessonDate } from '../../../sessions/components/TeacherSessionDialog'
import type { TeacherSessionRecord } from '../../../sessions/services/teacherSessionService'
import {
    getTeacherAttendance, getTeacherTransferOptions, removeAttendanceStudent, setTeacherAttendancePresent, streamTeacherAttendance,
    transferTeacherAttendanceStudent, type AttendanceStudent, type AttendanceTransferOptions, type SessionAttendance,
} from '../services/teacherAttendanceService'
import './TeacherClassAttendance.css'
import { TeacherAttendanceAddStudent } from './TeacherAttendanceAddStudent'

type RowSave = { saving: true } | { saving: false; message: string }
type AttendanceAction = { kind: 'transfer' | 'remove'; student: AttendanceStudent }
const reconnectDelay = 5_000

function attendanceError(error: unknown, fallback: string) {
    const detail = isAxiosError<{ detail?: { message?: string } }>(error) ? error.response?.data.detail : undefined
    return detail?.message ?? fallback
}

export function TeacherLiveClassAttendance({ session, active = true }: { session: TeacherSessionRecord; active?: boolean }) {
    const [attendance, setAttendance] = useState<SessionAttendance | 'failed' | null>(null)
    const [reload, setReload] = useState(0)
    const [rowSaves, setRowSaves] = useState<Partial<Record<number, RowSave>>>({})
    const [action, setAction] = useState<AttendanceAction | null>(null)
    const [options, setOptions] = useState<AttendanceTransferOptions | null>(null)
    const [targetId, setTargetId] = useState('')
    const [actionError, setActionError] = useState('')
    const [actionBusy, setActionBusy] = useState(false)
    const [adding, setAdding] = useState(false)
    const dialog = useRef<HTMLDialogElement>(null)
    const revision = useRef(0)
    const hasPendingSave = Object.values(rowSaves).some(save => save?.saving)
    const writing = hasPendingSave || actionBusy || adding

    useEffect(() => {
        if (!active || writing) return
        let connection: AbortController | undefined
        let timer: number | undefined
        async function connect() {
            if (connection || document.hidden) return
            const request = new AbortController()
            connection = request
            const requestRevision = revision.current
            function update(result: SessionAttendance) {
                if (!request.signal.aborted && requestRevision === revision.current) setAttendance(result)
            }
            let delay = 0
            try {
                await streamTeacherAttendance(session.id, request.signal, update)
            } catch {
                if (request.signal.aborted) return
                delay = reconnectDelay
                try {
                    update(await getTeacherAttendance(session.id, request.signal))
                } catch {
                    if (!request.signal.aborted && requestRevision === revision.current) {
                        setAttendance(current => current ?? 'failed')
                    }
                }
            } finally {
                if (connection === request) {
                    connection = undefined
                    if (!request.signal.aborted) timer = window.setTimeout(connect, delay)
                }
            }
        }
        function disconnect() {
            connection?.abort()
            connection = undefined
            window.clearTimeout(timer)
        }
        function syncVisibility() {
            if (document.hidden) disconnect()
            else {
                window.clearTimeout(timer)
                void connect()
            }
        }
        syncVisibility()
        document.addEventListener('visibilitychange', syncVisibility)
        return () => {
            disconnect()
            document.removeEventListener('visibilitychange', syncVisibility)
        }
    }, [session.id, active, writing, reload])

    useEffect(() => {
        if (action && dialog.current && !dialog.current.open) dialog.current.showModal()
    }, [action])

    const transferStudentId = action?.kind === 'transfer' ? action.student.student_id : null
    useEffect(() => {
        if (transferStudentId === null) return
        const request = new AbortController()
        void getTeacherTransferOptions(session.id, transferStudentId, request.signal).then(result => {
            if (!request.signal.aborted) setOptions(result)
        }, error => {
            if (!request.signal.aborted) setActionError(attendanceError(error, 'Không tải được danh sách buổi đích.'))
        })
        return () => request.abort()
    }, [session.id, transferStudentId])

    const students = typeof attendance === 'object' && attendance ? attendance.students : []
    const canMark = typeof attendance === 'object' && attendance?.can_mark
    const closed = typeof attendance === 'object' && Boolean(attendance?.closed_at)
    const participantCount = students.filter(student => student.assignment !== 'transferred_out' || student.can_mark_after_close).length
    const target = options?.options.find(option => String(option.session_id) === targetId)

    function reloadAttendance() {
        revision.current += 1
        setAttendance(null)
        setRowSaves({})
        setReload(current => current + 1)
    }

    async function changePresence(studentId: number, present: boolean) {
        revision.current += 1
        setRowSaves(current => ({ ...current, [studentId]: { saving: true } }))
        try {
            await setTeacherAttendancePresent(session.id, studentId, present)
            setAttendance(current => current && current !== 'failed' ? {
                ...current,
                students: current.students.map(student => student.student_id === studentId ? { ...student, present, absent: false } : student),
            } : current)
            setRowSaves(current => ({ ...current, [studentId]: undefined }))
        } catch (error) {
            const message = attendanceError(error, 'Chưa xác nhận được kết quả. Tải lại danh sách để kiểm tra.')
            setRowSaves(current => ({ ...current, [studentId]: { saving: false, message } }))
        }
    }

    function openAction(kind: AttendanceAction['kind'], student: AttendanceStudent) {
        setOptions(null)
        setTargetId('')
        setActionError('')
        setAction({ kind, student })
    }

    async function confirmAction() {
        if (!action || actionBusy) return
        revision.current += 1
        setActionBusy(true)
        setActionError('')
        try {
            if (action.kind === 'remove' && action.student.removal_id) {
                await removeAttendanceStudent(session.id, action.student.student_id, action.student.removal_id)
            } else if (action.kind === 'transfer' && target && options) {
                await transferTeacherAttendanceStudent(session.id, action.student.student_id, options.original_session_id, target)
            } else {
                return
            }
            dialog.current?.close()
            reloadAttendance()
        } catch (error) {
            setActionError(attendanceError(error, 'Chưa xác nhận được kết quả. Đóng hộp thoại rồi tải lại danh sách để kiểm tra.'))
        } finally {
            setActionBusy(false)
        }
    }

    return (
        <div className="attendance-workspace">
            <header className="class-card attendance-toolbar">
                <div className="attendance-heading">
                    <span className="class-row-icon"><CalendarDays aria-hidden="true" /></span>
                    <div>
                        <h2>Điểm danh · {formatLessonDate(session.date)}</h2>
                        <p>{session.timeRange} · {session.topic}</p>
                    </div>
                </div>
                <div className="attendance-live-actions">
                    <button className="attendance-control" type="button" onClick={reloadAttendance} disabled={!attendance || hasPendingSave}>
                        Tải lại danh sách
                    </button>
                    {closed && <span className="attendance-tag" role="status">Đã tính vắng</span>}
                </div>
            </header>
            <section className="class-card attendance-roster" aria-busy={!attendance}>
                <header className="attendance-roster-heading">
                    <div className="attendance-heading">
                        <span className="class-row-icon"><Users aria-hidden="true" /></span>
                        <div><h2>Học sinh tham gia buổi này{attendance && attendance !== 'failed' ? ' (' + participantCount + ')' : ''}</h2></div>
                    </div>
                    {attendance && attendance !== 'failed' && attendance.can_add &&
                        <button type="button" className="class-button class-primary" disabled={hasPendingSave}
                            onClick={() => setAdding(true)}><UserPlus size={16} aria-hidden="true" />Thêm học sinh</button>}
                </header>
                {!attendance && <p role="status" className="class-empty">Đang tải danh sách điểm danh…</p>}
                {attendance === 'failed' && <p role="alert" className="class-empty">Không tải được danh sách. Bấm Tải lại danh sách để thử lại.</p>}
                {attendance && attendance !== 'failed' && !canMark && !closed && <p className="class-empty">Có thể điểm danh khi buổi học bắt đầu.</p>}
                {attendance && attendance !== 'failed' && !students.length && <p className="class-empty">Chưa có học sinh trong danh sách của buổi này.</p>}
                {students.length > 0 && <div className="attendance-table-wrap" tabIndex={0} role="region" aria-label="Danh sách điểm danh">
                    <table>
                        <thead><tr><th scope="col">Học sinh</th><th scope="col">Trạng thái</th><th scope="col">Thao tác</th></tr></thead>
                        <tbody>
                            {students.map(student => {
                                const save = rowSaves[student.student_id]
                                const movedOut = student.assignment === 'transferred_out'
                                const showCheckbox = closed ? student.can_mark_after_close : !movedOut
                                return <tr key={student.student_id}>
                                    <th scope="row"><div className="attendance-name">
                                        <strong>{student.full_name}</strong>
                                        {student.assignment === 'transferred_in' && <span className="attendance-tag">Chuyển ca đến</span>}
                                    </div></th>
                                    <td>
                                        <span className="attendance-mobile-label" aria-hidden="true">Trạng thái</span>
                                        <div className="attendance-live-status">
                                            {save?.saving && <span role="status">Đang lưu…</span>}
                                            {showCheckbox &&
                                                <label className="attendance-live-choice">
                                                    <input type="checkbox" aria-label={'Có mặt · ' + student.full_name}
                                                        checked={student.present} disabled={!canMark || Boolean(save)}
                                                        onChange={event => void changePresence(student.student_id, event.target.checked)} />
                                                    {student.present ? 'Có mặt' : student.absent ? <span className="attendance-tag" data-tone="absent">Vắng</span> : 'Chưa điểm danh'}
                                                </label>}
                                            {save && !save.saving && <p className="attendance-live-error" role="alert">{save.message}</p>}
                                            {movedOut && <span className="attendance-tag" data-tone="warning">
                                                {student.absent ? 'Ca học bù' : 'Đã chuyển buổi'}{student.destination ? ' · ' + student.destination : ''}
                                            </span>}
                                        </div>
                                    </td>
                                    <td>
                                        {student.removal_id && <button type="button" className="class-button" disabled={hasPendingSave}
                                            onClick={() => openAction('remove', student)}>Gỡ khỏi buổi</button>}
                                        {!closed && !movedOut && !student.present && <button className="class-button" type="button"
                                            disabled={hasPendingSave || Boolean(save)} onClick={() => openAction('transfer', student)}>Chuyển buổi</button>}
                                    </td>
                                </tr>
                            })}
                        </tbody>
                    </table>
                </div>}
            </section>
            <dialog ref={dialog} className="lesson-dialog" aria-labelledby="attendance-action-title"
                onClose={() => setAction(null)} onCancel={event => { if (actionBusy) event.preventDefault() }}>
                <header className="dialog-head">
                    <h2 id="attendance-action-title">{action?.kind === 'remove' ? 'Gỡ học sinh khỏi buổi' : 'Chuyển buổi'}</h2>
                </header>
                <form onSubmit={event => { event.preventDefault(); void confirmAction() }}>
                    <div className="dialog-body">
                        {action?.kind === 'remove' && <p>
                            Trả {action.student.full_name} về {action.student.previous_session_label ?? 'ca trước đó'}.
                            {action.student.present && ' Kết quả Có mặt ở buổi đang xem sẽ bị gỡ.'}
                        </p>}
                        {action?.kind === 'transfer' && (options ? (options.options.length ?
                            <label className="attendance-live-target">Buổi đích
                                <select className="attendance-control" value={targetId} disabled={actionBusy} onChange={event => setTargetId(event.target.value)}>
                                    <option value="">Chọn buổi</option>
                                    {options.options.map(option => <option key={option.session_id} value={option.session_id}>{option.label}</option>)}
                                </select>
                            </label> : <p>Không có buổi cùng tuần dạy còn mở.</p>) : !actionError && <p role="status">Đang tải các buổi…</p>)}
                        {actionError && <p role="alert" className="attendance-live-error">{actionError}</p>}
                    </div>
                    <footer className="dialog-footer">
                        <button type="button" className="class-button" autoFocus disabled={actionBusy} onClick={() => dialog.current?.close()}>Hủy</button>
                        <button type="submit" className="class-button class-primary" disabled={actionBusy || (action?.kind === 'transfer' && !target)}>
                            {actionBusy ? 'Đang lưu…' : action?.kind === 'remove' ? 'Xác nhận gỡ' : 'Xác nhận chuyển'}
                        </button>
                    </footer>
                </form>
            </dialog>
            {adding && <TeacherAttendanceAddStudent sessionId={session.id} onClose={() => setAdding(false)} onAdded={reloadAttendance} />}
        </div>
    )
}
