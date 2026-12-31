import { DialogHead } from '../../../../../components/DialogHead'
import { confirmDialog } from '../../../../../components/confirmDialog'
import { useLiveAttendance } from '../useLiveAttendance'
import { TeacherAttendancePicker } from './TeacherAttendancePicker'
import { isAxiosError } from 'axios'
import { CalendarDays, ChevronLeft, ChevronRight, FileText, Plus, RefreshCw, UserRound, Users, WifiOff, ArrowLeftRight } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { formatDayMonthYear } from '../../../../../lib/date'
import { formatLessonDate } from '../../../sessions/components/TeacherSessionDialog'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import {
    getTeacherTransferOptions, removeAttendanceStudent, saveTeacherAttendanceNote, saveTeacherAttendanceStudentNote, setTeacherAttendanceStatus,
    transferTeacherAttendanceStudent, type AttendanceStudent, type AttendanceTransferOptions,
} from '../services/teacherAttendanceService'
import { TeacherAttendanceAddStudent } from './TeacherAttendanceAddStudent'
import { attendanceStatuses, TeacherAttendanceSummary } from './TeacherAttendanceSummary'
import { TeacherAttendanceStatusSelect } from './TeacherAttendanceStatusSelect'
import { TeacherAttendanceRowNote } from './TeacherAttendanceRowNote'
import type { AttendanceStatus } from '../types/attendancePreview'

type RowSave = { saving: true } | { saving: false; message: string }
type AttendanceAction = { kind: 'remove'; student: AttendanceStudent }
    | { kind: 'transfer'; student: AttendanceStudent; fromSessionId: number }
type AttendanceNavigation = { sessions: TeacherSessionRecord[]; onSelect: (sessionId: number) => void }
const assignmentOrder: Record<AttendanceStudent['assignment'], number> = {
    assigned: 0,
    transferred_in: 1,
    transferred_out: 2,
}

function attendanceError(error: unknown, fallback: string) {
    const detail = isAxiosError<{ detail?: { message?: string } }>(error) ? error.response?.data.detail : undefined
    return detail?.message ?? fallback
}

function getStatus(student: AttendanceStudent): AttendanceStatus {
    return student.present ? 'present' : student.absent ? 'absent' : 'pending'
}

export function TeacherLiveClassAttendance({ session, active = true, navigation }: {
    session: TeacherSessionRecord
    active?: boolean
    navigation?: AttendanceNavigation
}) {
    const [rowSaves, setRowSaves] = useState<Partial<Record<number, RowSave>>>({})
    const [action, setAction] = useState<AttendanceAction | null>(null)
    const [options, setOptions] = useState<AttendanceTransferOptions | null>(null)
    const [targetId, setTargetId] = useState('')
    const [confirmClearPresence, setConfirmClearPresence] = useState(false)
    const [actionError, setActionError] = useState('')
    const [actionBusy, setActionBusy] = useState(false)
    const [adding, setAdding] = useState(false)
    const [filter, setFilter] = useState('')
    const [noteDraft, setNoteDraft] = useState<string>()
    const [noteSave, setNoteSave] = useState<'saving' | 'saved' | 'failed'>()
    const noteId = useId()
    const dialog = useRef<HTMLDialogElement>(null)
    const hasPendingSave = Object.values(rowSaves).some(save => save?.saving)
    const writing = hasPendingSave || actionBusy || adding || noteSave === 'saving'

    const { attendance, reconnecting, setAttendance, invalidate, refresh } = useLiveAttendance(session.id, active && !writing)

    useEffect(() => {
        if (action && dialog.current && !dialog.current.open) dialog.current.showModal()
    }, [action])

    const transferStudentId = action?.kind === 'transfer' ? action.student.student_id : null
    const transferFromSessionId = action?.kind === 'transfer' ? action.fromSessionId : null
    const editingTransfer = transferFromSessionId !== null && transferFromSessionId !== session.id
    useEffect(() => {
        if (transferStudentId === null || transferFromSessionId === null) return
        const request = new AbortController()
        void getTeacherTransferOptions(transferFromSessionId, transferStudentId, request.signal, editingTransfer ? session.id : undefined).then(result => {
            if (request.signal.aborted) return
            if (editingTransfer && result.original_session_id !== session.id) {
                setActionError('Lượt chuyển ca đã thay đổi. Đóng hộp thoại rồi mở lại.')
                return
            }
            setOptions(result)
        }, error => {
            if (!request.signal.aborted) setActionError(attendanceError(error, 'Không tải được danh sách buổi đích.'))
        })
        return () => request.abort()
    }, [session.id, transferStudentId, transferFromSessionId, editingTransfer])

    const students = attendance && attendance !== 'failed'
        ? [...attendance.students].sort((first, second) => assignmentOrder[first.assignment] - assignmentOrder[second.assignment])
        : []
    const canMark = typeof attendance === 'object' && attendance?.can_mark
    // Danh sách tự cập nhật, nên nút tải lại chỉ hiện khi mất kết nối hoặc có dòng lưu hỏng.
    const needsReload = attendance === 'failed' || reconnecting || Object.values(rowSaves).some(save => save && !save.saving)
    const closed = typeof attendance === 'object' && Boolean(attendance?.closed_at)
    const participants = students.filter(student => student.assignment !== 'transferred_out' || student.absent || student.can_mark_after_close)
    const totals = { present: 0, absent: 0, pending: 0 }
    for (const student of participants) totals[getStatus(student)]++
    const shown = filter ? participants.filter(student => getStatus(student) === filter) : students
    const sessionIndex = navigation?.sessions.findIndex(entry => entry.id === session.id) ?? -1
    const target = options?.options.find(option => String(option.session_id) === targetId)
    const needsPresenceCorrection = Boolean(options?.present_in_current_session)
    const transferReady = Boolean(target && (!needsPresenceCorrection || confirmClearPresence))
    const savedNote = attendance && attendance !== 'failed' ? attendance.note ?? '' : ''
    const note = noteDraft ?? savedNote

    async function switchSession(sessionId: number) {
        if (sessionId === session.id) return
        if (note !== savedNote && !await confirmDialog('Ghi chú buổi học chưa lưu. Chuyển buổi và bỏ thay đổi?')) return
        navigation?.onSelect(sessionId)
    }

    async function saveNote() {
        if (!canMark || note === savedNote || noteSave === 'saving') return
        invalidate()
        setNoteSave('saving')
        try {
            await saveTeacherAttendanceNote(session.id, note)
            setAttendance(current => current && current !== 'failed' ? { ...current, note } : current)
            setNoteDraft(undefined)
            setNoteSave('saved')
        } catch {
            setNoteSave('failed')
        }
    }

    async function saveStudentNote(studentId: number, note: string) {
        await saveTeacherAttendanceStudentNote(session.id, studentId, note)
        invalidate()
        setAttendance(current => current && current !== 'failed' ? {
            ...current,
            students: current.students.map(student => student.student_id === studentId ? { ...student, note } : student),
        } : current)
        refresh()
    }

    function reloadAttendance() {
        invalidate()
        setAttendance(null)
        setRowSaves({})
        refresh()
    }

    async function changeStatus(studentId: number, status: AttendanceStatus) {
        if (!canMark) return
        invalidate()
        setRowSaves(current => ({ ...current, [studentId]: { saving: true } }))
        try {
            await setTeacherAttendanceStatus(session.id, studentId, status)
            setAttendance(current => current && current !== 'failed' ? {
                ...current,
                students: current.students.map(student => student.student_id === studentId
                    ? { ...student, present: status === 'present', absent: status === 'absent' } : student),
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
        setConfirmClearPresence(false)
        setActionError('')
        if (kind === 'remove') {
            setAction({ kind, student })
        } else {
            const fromSessionId = student.assignment === 'transferred_out' ? student.destination_session_id : session.id
            if (fromSessionId != null) setAction({ kind, student, fromSessionId })
        }
    }

    async function confirmAction() {
        if (!action || actionBusy) return
        invalidate()
        setActionBusy(true)
        setActionError('')
        try {
            if (action.kind === 'remove' && action.student.removal_id) {
                await removeAttendanceStudent(session.id, action.student.student_id, action.student.removal_id)
            } else if (action.kind === 'transfer' && target && options && transferReady) {
                await transferTeacherAttendanceStudent(action.fromSessionId, action.student.student_id, options.original_session_id, target,
                    needsPresenceCorrection && confirmClearPresence)
            } else {
                return
            }
            dialog.current?.close()
            reloadAttendance()
        } catch (error) {
            setActionError(attendanceError(error, 'Chưa xác nhận được kết quả. Đóng hộp thoại rồi xem lại danh sách.'))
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
                        <h2>Buổi học · {formatLessonDate(session.date)}</h2>
                        <p>{session.timeRange} · {session.topic}</p>
                    </div>
                </div>
                {navigation && sessionIndex >= 0 && <div className="attendance-nav" role="group" aria-label="Chuyển buổi điểm danh">
                    <button type="button" aria-label="Buổi trước" disabled={writing || sessionIndex === 0}
                        onClick={() => switchSession(navigation.sessions[sessionIndex - 1].id)}><ChevronLeft aria-hidden="true" /></button>
                    <TeacherAttendancePicker value={session.id} disabled={writing} onSelect={id => switchSession(Number(id))}
                        choices={navigation.sessions.map(entry => ({
                            id: entry.id, week: entry.teachingWeek ? `Buổi ${entry.teachingWeek}` : '',
                            date: formatDayMonthYear(entry.date), time: entry.timeRange,
                        }))} />
                    <button type="button" aria-label="Buổi sau" disabled={writing || sessionIndex === navigation.sessions.length - 1}
                        onClick={() => switchSession(navigation.sessions[sessionIndex + 1].id)}><ChevronRight aria-hidden="true" /></button>
                </div>}
                <select className="attendance-control" aria-label="Lọc học sinh theo trạng thái" value={filter}
                    disabled={!attendance || attendance === 'failed'} onChange={event => setFilter(event.target.value)}>
                    <option value="">Tất cả học sinh</option>
                    {attendanceStatuses.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
                </select>
            </header>
            <div className="attendance-grid">
                <section className="class-card attendance-roster" aria-busy={!attendance}>
                    <header className="attendance-roster-heading">
                        <div className="attendance-heading">
                            <span className="class-row-icon"><Users aria-hidden="true" /></span>
                            <div>
                                <h2>Học sinh tham gia buổi này{attendance && attendance !== 'failed' ? ` (${participants.length})` : ''}</h2>
                                {reconnecting ? (
                                    <p role="status" className="attendance-reconnecting">
                                        <WifiOff size={15} aria-hidden="true" /> Đang kết nối lại…
                                    </p>
                                ) : <p>Gồm học sinh của lớp, học sinh chuyển ca và học sinh cô thêm vào buổi.</p>}
                            </div>
                        </div>
                        <div className="attendance-live-actions">
                            {needsReload && <button className="class-button" type="button" onClick={reloadAttendance} disabled={!attendance || hasPendingSave}>
                                <RefreshCw size={16} aria-hidden="true" />Tải lại danh sách</button>}
                            {attendance && attendance !== 'failed' && attendance.can_add &&
                                <button type="button" className="class-button class-primary" disabled={hasPendingSave}
                                    onClick={() => { setFilter(''); setAdding(true) }}><Plus size={16} aria-hidden="true" />
                                    {canMark ? 'Thêm học sinh' : 'Chuyển học sinh vào'}</button>}
                        </div>
                    </header>
                    {!attendance && <p role="status" className="class-empty">Đang tải danh sách điểm danh…</p>}
                    {attendance === 'failed' && <p role="alert" className="class-empty">Không tải được danh sách. Bấm Tải lại danh sách để thử lại.</p>}
                    {attendance && attendance !== 'failed' && !canMark && <p className="class-empty">
                        {attendance.handled_by ? `Buổi này do ${attendance.handled_by} phụ trách điểm danh. Bạn chỉ xem được danh sách.`
                            : 'Điểm danh và ghi chú mở khi buổi học bắt đầu.'}</p>}
                    {attendance && attendance !== 'failed' && !shown.length && <p className="class-empty">
                        {students.length ? 'Không có học sinh ở trạng thái này.' : 'Chưa có học sinh trong danh sách của buổi này.'}
                    </p>}
                    {shown.length > 0 && <div className="attendance-table-wrap" tabIndex={0} role="region" aria-label="Danh sách điểm danh">
                        <table className="attendance-live-table">
                            <thead><tr><th scope="col">Học sinh</th><th scope="col">Trạng thái</th><th scope="col">Ghi chú</th><th scope="col">Thao tác</th></tr></thead>
                            <tbody>
                                {shown.map(student => {
                                    const save = rowSaves[student.student_id]
                                    const movedOut = student.assignment === 'transferred_out'
                                    const showStatus = closed ? student.can_mark_after_close : !movedOut
                                    const birthDate = student.date_of_birth ? formatDayMonthYear(student.date_of_birth) : null
                                    const studentLabel = birthDate ? `${student.full_name} · Ngày sinh ${birthDate}` : student.full_name
                                    return <tr key={student.student_id} data-assignment={student.assignment}>
                                        <th scope="row"><div className="attendance-name">
                                            <span className="class-row-icon"><UserRound aria-hidden="true" /></span>
                                            <strong>{student.full_name}</strong>
                                            {birthDate && <time dateTime={student.date_of_birth ?? undefined}>{birthDate}</time>}
                                            {student.assignment === 'transferred_in' && <span className="attendance-tag">Chuyển ca đến</span>}
                                        </div></th>
                                        <td>
                                            <span className="attendance-mobile-label" aria-hidden="true">Trạng thái</span>
                                            <div className="attendance-live-status">
                                                {save?.saving && <span className="sr-only" role="status">Đang lưu…</span>}
                                                {showStatus && <TeacherAttendanceStatusSelect
                                                    student={studentLabel}
                                                    status={getStatus(student)} disabled={!canMark || Boolean(save)}
                                                    onChange={status => void changeStatus(student.student_id, status)} />}
                                                {!showStatus && student.absent && <span className="attendance-tag" data-tone="absent">Vắng</span>}
                                                {save && !save.saving && <p className="attendance-live-error" role="alert">{save.message}</p>}
                                                {movedOut && <div className="attendance-transfer-status">
                                                    <span className="attendance-tag" data-tone="transferred">Đã chuyển ca</span>
                                                    {student.destination && <span className="attendance-destination" title={student.destination}>
                                                        {student.absent ? `Ca học bù · ${student.destination}` : student.destination}
                                                    </span>}
                                                </div>}
                                            </div>
                                        </td>
                                        <td>
                                            <span className="attendance-mobile-label" aria-hidden="true">Ghi chú</span>
                                            <TeacherAttendanceRowNote student={studentLabel} savedNote={student.note ?? ''} disabled={!canMark}
                                                onSave={note => saveStudentNote(student.student_id, note)} />
                                        </td>
                                        <td>
                                            <div className="attendance-row-actions">
                                                {canMark && student.removal_id && <button type="button" className="class-button" disabled={hasPendingSave}
                                                    onClick={() => openAction('remove', student)}>Gỡ khỏi buổi</button>}
                                                {canMark && !movedOut && <button className="class-button" type="button"
                                                    disabled={hasPendingSave || Boolean(save)}
                                                    onClick={() => openAction('transfer', student)}>Chuyển buổi</button>}
                                                {canMark && movedOut && student.destination_session_id != null && <button className="class-button" type="button"
                                                    disabled={hasPendingSave} onClick={() => openAction('transfer', student)}>Sửa chuyển ca</button>}
                                            </div>
                                        </td>
                                    </tr>
                                })}
                            </tbody>
                        </table>
                    </div>}
                </section>
                {attendance && attendance !== 'failed' && <TeacherAttendanceSummary totals={totals}>
                    <form className="attendance-notes" aria-labelledby={`${noteId}-label`} onSubmit={event => { event.preventDefault(); void saveNote() }}>
                        <label id={`${noteId}-label`} htmlFor={noteId}><FileText aria-hidden="true" />Ghi chú buổi học</label>
                        <textarea id={noteId} name="note" className="attendance-session-note" rows={4} maxLength={16000}
                            placeholder="Nhập ghi chú chung cho buổi học…" value={note} disabled={!canMark} readOnly={noteSave === 'saving'}
                            onChange={event => { setNoteDraft(event.target.value); setNoteSave(undefined) }} />
                        {canMark && (note !== savedNote || noteSave) && <div className="attendance-live-actions">
                            <button className="class-button" type="submit" disabled={note === savedNote || noteSave === 'saving'}>
                                {noteSave === 'saving' ? 'Đang lưu…' : 'Lưu ghi chú'}
                            </button>
                            {noteSave === 'saved' && <span role="status">Đã lưu ghi chú</span>}
                            {noteSave === 'failed' && <span role="alert" className="attendance-live-error">Chưa lưu được ghi chú. Hãy thử lại.</span>}
                        </div>}
                    </form>
                </TeacherAttendanceSummary>}
            </div>
            <dialog ref={dialog} className="lesson-dialog" aria-labelledby="attendance-action-title"
                onClose={() => setAction(null)} onCancel={event => { if (actionBusy) event.preventDefault() }}>
                <DialogHead icon={ArrowLeftRight} title={action?.kind === 'remove' ? 'Gỡ học sinh khỏi buổi' : editingTransfer ? 'Sửa chuyển ca' : 'Chuyển buổi'} id="attendance-action-title" busy={actionBusy} />
                <form onSubmit={event => { event.preventDefault(); void confirmAction() }}>
                    <div className="dialog-body">
                        {action?.kind === 'remove' && <p>
                            Trả {action.student.full_name} về {action.student.previous_session_label ?? 'ca trước đó'}.
                            {action.student.present && ' Kết quả Có mặt ở buổi đang xem sẽ bị gỡ.'}
                        </p>}
                        {action?.kind === 'transfer' && !editingTransfer && <p><strong>{action.student.full_name}</strong> · HS{action.student.student_id}</p>}
                        {editingTransfer && <p>{action?.student.full_name} đang được xếp vào {action?.student.destination}.</p>}
                        {action?.kind === 'transfer' && (options ? (options.options.length ?
                            <label className="attendance-live-target">Buổi đích
                                <select className="attendance-control" value={targetId} disabled={actionBusy} onChange={event => setTargetId(event.target.value)}>
                                    <option value="">Chọn buổi</option>
                                    {options.options.map(option => <option key={option.session_id} value={option.session_id}>
                                        {editingTransfer && option.session_id === session.id ? `Trả về ca gốc · ${option.label}` : option.label}
                                        {option.closed ? ' · Đã kết thúc hoặc chốt' : ''}
                                    </option>)}
                                </select>
                            </label> : <p>Không có buổi khác cùng bài.</p>) : !actionError && <p role="status">Đang tải các buổi…</p>)}
                        {needsPresenceCorrection && Boolean(options?.options.length) && <label className="attendance-transfer-confirmation">
                            <input type="checkbox" checked={confirmClearPresence} disabled={actionBusy}
                                onChange={event => setConfirmClearPresence(event.target.checked)} />
                            Bỏ kết quả Có mặt ở ca hiện tại khi chuyển buổi
                        </label>}
                        {actionError && <p role="alert" className="attendance-live-error">{actionError}</p>}
                    </div>
                    <footer className="dialog-footer">
                        <button type="button" className="class-button" autoFocus disabled={actionBusy} onClick={() => dialog.current?.close()}>Hủy</button>
                        <button type="submit" className="class-button class-primary" disabled={actionBusy || (action?.kind === 'transfer' && !transferReady)}>
                            {actionBusy ? 'Đang lưu…' : action?.kind === 'remove' ? 'Xác nhận gỡ' : 'Xác nhận chuyển'}
                        </button>
                    </footer>
                </form>
            </dialog>
            {adding && <TeacherAttendanceAddStudent sessionId={session.id} upcoming={!canMark}
                onClose={() => setAdding(false)} onAdded={reloadAttendance} />}
        </div>
    )
}
