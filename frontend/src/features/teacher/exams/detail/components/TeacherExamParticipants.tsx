import { examClassKey, examClassLabels } from '../../examClasses'
import { TeacherAttemptDialog } from './TeacherAttemptDialog'
import type { AttemptAction } from '../services/teacherAttemptService'
import { useState } from 'react'
import Link from 'next/link'
import { CalendarDays, CircleCheck, Clock, MonitorCheck, Search, WifiOff } from 'lucide-react'
import { searchText } from '../../../../../lib/text'
import type { ExamMonitorStudent } from '../../overview/services/publishedExamService'
import { examProgressGroups, examScoreNumber, examStudentGroup, type ExamStudentFilter } from '../teacherExamStatus'
import styles from '../TeacherExamDetails.module.css'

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

export function TeacherExamParticipants({ examId, students, initialFilter, canExtend, serverNow, onRefresh }: {
    examId: number
    students: ExamMonitorStudent[]
    initialFilter: ExamStudentFilter
    canExtend: boolean
    serverNow: string
    onRefresh: () => void
}) {
    const [group, setGroup] = useState<ExamStudentFilter>(initialFilter)
    const [alertsOnly, setAlertsOnly] = useState(false)
    const [selectedClass, setSelectedClass] = useState('')
    const [query, setQuery] = useState('')
    const [action, setAction] = useState<Extract<AttemptAction, { attemptId: number }> | null>(null)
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

    return (
        <section className={styles.panel} aria-labelledby="teacher-exam-students-title">
            <h2 id="teacher-exam-students-title"><CalendarDays aria-hidden="true" />Danh sách học sinh</h2>
            {message && <p role="status" className={styles.notice}>{message}</p>}
            {action && <TeacherAttemptDialog examId={examId} action={action} changed={changed}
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
                                            {student.integrity_reasons?.length > 0 && (
                                                <details className={styles.integrity} data-level={student.integrity}>
                                                    <summary>{student.integrity === 'flagged' ? 'Cần xem lại' : 'Cảnh báo'}</summary>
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
