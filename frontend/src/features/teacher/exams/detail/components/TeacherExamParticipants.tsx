import { primaryButton, secondaryButton } from '../../../../../components/buttonClasses'
import { DialogHead } from '../../../../../components/DialogHead'
import { examClassKey, examClassLabels } from '../../examClasses'
import { TeacherAttemptDialog } from './TeacherAttemptDialog'
import { confirmDialog } from '../../../../../components/confirmDialog'
import { examSettingsError, removeExamStudent } from '../settings/services/teacherExamSettingsService'
import type { AttemptAction } from '../services/teacherAttemptService'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CalendarDays, CircleCheck, Clock, MonitorCheck, Search, WifiOff, ScrollText } from 'lucide-react'
import { searchText } from '../../../../../lib/text'
import { readExamLog, type ExamLogEntry, type ExamMonitorStudent } from '../../overview/services/publishedExamService'
import { examProgressGroups, examScoreNumber, examStudentGroup, type ExamStudentFilter } from '../teacherExamStatus'
import styles from '../teacherExamDetailsClasses'

const groups = [
    { value: 'all', label: 'Tất cả' },
    ...examProgressGroups,
] as const

const states = {
    in_progress: { label: 'Đang thi', icon: MonitorCheck },
    disconnected: { label: 'Mất kết nối', icon: WifiOff },
    not_started: { label: 'Chưa vào thi', icon: Clock },
    submitted: { label: 'Đã nộp bài', icon: CircleCheck },
    auto_submitted: { label: 'Đã nộp tự động', icon: CircleCheck },
}

export function TeacherExamParticipants({ examId, students, initialFilter, readOnly, canExtend, canRemove, serverNow, answersReleased = false, onRefresh }: {
    examId: number
    answersReleased?: boolean
    students: ExamMonitorStudent[]
    initialFilter: ExamStudentFilter
    readOnly?: boolean
    canExtend: boolean
    canRemove?: boolean
    serverNow: string
    onRefresh: () => void
}) {
    const [group, setGroup] = useState<ExamStudentFilter>(initialFilter)
    const [alertsOnly, setAlertsOnly] = useState(false)
    const [selectedClass, setSelectedClass] = useState('')
    const [query, setQuery] = useState('')
    const [action, setAction] = useState<Extract<AttemptAction, { attemptId: number }> | null>(null)
    const [log, setLog] = useState<{ attemptId: number; name: string }>()
    const [message, setMessage] = useState('')
    const current = students.find(student => student.attempt_id === action?.attemptId)
    const changed = !canExtend || !current || (action?.kind === 'reopen'
        ? current.state !== 'auto_submitted' : examStudentGroup(current.state) !== 'in_progress')
    const list = students
    const classes = examClassLabels(list, 'Giao riêng')
    const normalizedQuery = searchText(query.trim())
    const matching = list.filter(student =>
        (!selectedClass || examClassKey(student) === selectedClass) &&
        searchText(student.full_name).includes(normalizedQuery),
    )
    const counts = { all: matching.length, in_progress: 0, submitted: 0, not_started: 0 }
    for (const student of matching) counts[examStudentGroup(student.state)]++
    const filtered = group === 'all' ? matching : matching.filter(student => examStudentGroup(student.state) === group)
    const alerts = filtered.filter(student => student.integrity === 'warning' || student.integrity === 'flagged')
    const visible = alertsOnly ? alerts : filtered

    async function remove(student: ExamMonitorStudent) {
        if (!await confirmDialog(`Gỡ ${student.full_name} khỏi bài này? Em chưa bắt đầu làm bài nên không mất dữ liệu.`, 'Gỡ học sinh')) return
        try {
            await removeExamStudent(examId, student.student_id)
            setMessage(`Đã gỡ ${student.full_name} khỏi bài.`)
        } catch (reason) {
            setMessage(examSettingsError(reason))
        }
        onRefresh()
    }

    return (
        <section className={styles.panel} aria-labelledby="teacher-exam-students-title">
            <h2 id="teacher-exam-students-title"><CalendarDays aria-hidden="true" />Danh sách học sinh</h2>
            {log && <AttemptLog key={log.attemptId} examId={examId} {...log} close={() => setLog(undefined)} />}
            {message && <p role="status" className={styles.notice}>{message}</p>}
            {action && <TeacherAttemptDialog examId={examId} action={action} changed={changed} answersReleased={answersReleased}
                onClose={() => setAction(null)} onRefresh={onRefresh}
                onComplete={text => { setAction(null); setMessage(text); onRefresh() }} />}
            <div className={styles.filters}>
                <select aria-label="Lọc học sinh theo lớp" value={selectedClass} onChange={event => setSelectedClass(event.target.value)}>
                    <option value="">Tất cả lớp</option>
                    {[...classes].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                </select>
                <label className={styles.search}>
                    <Search size={18} aria-hidden="true" />
                    <input type="search" aria-label="Tìm học sinh" placeholder="Tìm học sinh…" value={query} onChange={event => setQuery(event.target.value)} />
                </label>
                <div className={styles.statusFilters} role="group" aria-label="Lọc theo trạng thái làm bài">
                    {groups.map(({ value, label }) => (
                        <button key={value} type="button" aria-pressed={group === value} onClick={() => setGroup(value)}>
                            {label} ({counts[value]})
                        </button>
                    ))}
                    <button type="button" aria-pressed={alertsOnly} onClick={() => setAlertsOnly(value => !value)}>
                        Có cảnh báo ({alerts.length})
                    </button>
                </div>
            </div>
            {visible.length ? (
                <div className={styles.tableScroll} tabIndex={0} role="region" aria-label="Bảng học sinh">
                    <table className={styles.table}>
                        <thead>
                            <tr>{['Học sinh', 'Lớp', 'Trạng thái', 'Vào thi', 'Nộp bài', 'Điểm thi'].map(label => (
                                <th key={label} scope="col">{label}</th>
                            ))}</tr>
                        </thead>
                        <tbody>
                            {visible.map(student => {
                                const { label, icon: StateIcon } = states[student.state]
                                const started = student.started_at?.slice(11, 16) || '—'
                                const submitted = student.submitted_at?.slice(11, 16) || '—'
                                const attemptId = student.attempt_id
                                const kind = student.state === 'auto_submitted' ? 'reopen'
                                    : examStudentGroup(student.state) === 'in_progress' ? 'force-submit' : null
                                const name = [student.full_name, student.class_name, `Mã HS ${student.student_id}`].filter(Boolean).join(' · ')
                                const hasScore = student.score != null && student.max_score != null
                                return (
                                    <tr key={student.student_id}>
                                        <th scope="row">
                                            <span className={styles.studentName}>
                                                <span className={styles.avatar} aria-hidden="true">{student.full_name.trim().split(/\s+/).at(-1)?.charAt(0).toLocaleUpperCase('vi')}</span>
                                                {student.full_name}
                                            </span>
                                            {student.homework_due_at && <small className="block font-normal">
                                                Hạn nộp {student.homework_due_at.slice(11, 16)} · {student.homework_due_at.slice(0, 10).split('-').reverse().join('/')}
                                            </small>}
                                            {!readOnly && attemptId != null && <button type="button"
                                                className="block py-1 text-sm font-semibold text-blue-700 hover:underline"
                                                aria-label={'Nhật ký thi của ' + student.full_name}
                                                onClick={() => setLog({ attemptId, name: student.full_name })}>Nhật ký thi</button>}
                                            {student.integrity_reasons?.length > 0 && (
                                                <details className={styles.integrity} data-level={student.integrity}>
                                                    <summary className="cursor-pointer list-none underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">{student.integrity === 'flagged' ? 'Cần xem lại' : 'Cảnh báo'}</summary>
                                                    {student.integrity_reasons.map(reason => <div key={reason}>{reason}</div>)}
                                                </details>
                                            )}
                                        </th>
                                        <td>{classes.get(examClassKey(student))}</td>
                                        <td><span className={styles.studentState} data-state={student.state}
                                            title={student.state === 'disconnected' ? 'Chưa có cập nhật gần đây' : undefined}>
                                            <StateIcon size={16} aria-hidden="true" />{label}
                                        </span>{canExtend && student.attempt_id != null && examStudentGroup(student.state) === 'in_progress'
                                            && Date.parse(student.deadline_at ?? '') > Date.parse(serverNow) && (
                                            <Link className={styles.extendStudentLink} href={`/teacher-exams/${examId}?tab=settings&student=${student.student_id}`}
                                                aria-label={`Gia hạn riêng cho ${student.full_name}`}>Gia hạn</Link>
                                        )}
                                        {canExtend && attemptId != null && kind && (
                                            <button type="button" className={styles.extendStudentLink}
                                                onClick={() => { setMessage(''); setAction({ kind, attemptId, name }) }}>
                                                {kind === 'reopen' ? 'Mở lại lượt' : 'Nộp hộ'}
                                            </button>
                                        )}
                                        {canRemove && attemptId == null && (
                                            <button type="button" className={styles.extendStudentLink}
                                                onClick={() => void remove(student)}>Gỡ khỏi bài</button>
                                        )}</td>
                                        <td>{started}</td>
                                        <td>{submitted}</td>
                                        <td>{hasScore ? <strong className={styles.score}>{examScoreNumber.format(Number(student.score))}/{examScoreNumber.format(Number(student.max_score))}</strong>
                                            : examStudentGroup(student.state) === 'submitted' ? 'Chờ chấm' : '—'}</td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            ) : <p className={styles.notice} role="status">
                {list.length ? 'Không tìm thấy học sinh phù hợp.' : 'Kỳ thi chưa có học sinh.'}
            </p>}
        </section>
    )
}


const eventLabels: Record<string, string> = {
    visibility_hidden: 'Ẩn trang thi', visibility_visible: 'Hiện lại trang thi',
    blur: 'Rời cửa sổ', focus: 'Quay lại cửa sổ', fullscreen_exit: 'Thoát toàn màn hình',
    fullscreen_enter: 'Vào toàn màn hình', offline: 'Mất mạng', online: 'Có mạng trở lại',
    pagehide: 'Rời trang', copy: 'Sao chép', paste: 'Dán', contextmenu: 'Mở menu ngữ cảnh',
}

function AttemptLog({ examId, attemptId, name, close }: { examId: number; attemptId: number; name: string; close: () => void }) {
    const modal = useRef<HTMLDialogElement>(null)
    const pending = useRef<AbortController | null>(null)
    const [entries, setEntries] = useState<ExamLogEntry[]>([])
    const [before, setBefore] = useState<number | null>(null)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const load = useCallback(async (cursor: number | null) => {
        pending.current?.abort()
        const controller = new AbortController()
        pending.current = controller
        setBusy(true)
        setFailed(false)
        if (!cursor) { setEntries([]); setBefore(null) }
        try {
            const page = await readExamLog(examId, attemptId, cursor, controller.signal)
            if (controller.signal.aborted) return
            setEntries(old => cursor ? [...old, ...page.items] : page.items)
            setBefore(page.before)
        } catch {
            if (!controller.signal.aborted) setFailed(true)
        } finally {
            if (!controller.signal.aborted) setBusy(false)
        }
    }, [examId, attemptId])
    useEffect(() => {
        modal.current?.showModal()
        const timer = window.setTimeout(() => void load(null), 0)
        return () => {
            window.clearTimeout(timer)
            pending.current?.abort()
        }
    }, [load])
    return <dialog ref={modal} onClose={close} aria-label={'Nhật ký thi của ' + name}
            className="m-auto w-[min(94vw,32rem)] rounded-2xl bg-white p-5 text-left text-sm font-normal whitespace-normal text-slate-800 shadow-xl backdrop:bg-slate-950/40">
            <DialogHead icon={ScrollText} title={`Nhật ký thi · ${name}`} flush />
            <p className="my-3 text-slate-600">Giờ máy chủ nhận sự kiện, mới nhất trước. Mất mạng có thể làm sự kiện đến muộn. Cần đối chiếu trước khi kết luận.</p>
            <ol className="max-h-[48dvh] divide-y divide-blue-100 overflow-auto overscroll-contain">
                {entries.map(row => <li className="flex flex-wrap justify-between gap-2 py-3" key={row.id}>
                    <span>{eventLabels[row.type] ?? row.type}</span>
                    <time className="tabular-nums text-slate-600">{row.server_at.slice(8,10)}/{row.server_at.slice(5,7)} · {row.server_at.slice(11,19)}</time>
                </li>)}
            </ol>
            {busy ? <p role="status">Đang tải…</p> : failed ? <p role="alert">Chưa tải được nhật ký.</p>
                : !entries.length && <p>Chưa ghi nhận sự kiện trình duyệt.</p>}
            <div className="mt-3 flex justify-end gap-3">
                {before && <button className={secondaryButton} type="button" disabled={busy} onClick={() => void load(before)}>Xem cũ hơn</button>}
                <button type="button" disabled={busy} className={primaryButton} onClick={() => void load(null)}>Làm mới</button>
            </div>
    </dialog>
}
