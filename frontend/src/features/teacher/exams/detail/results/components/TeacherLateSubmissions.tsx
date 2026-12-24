import { RetryButton } from '../../../../../../components/RetryButton'
import { useState } from 'react'
import { Clock3 } from 'lucide-react'
import { formatDayMonthYear } from '../../../../../../lib/date'
import type { ExamMonitorStudent } from '../../../overview/services/publishedExamService'
import { TeacherAttemptDialog } from '../../components/TeacherAttemptDialog'
import type { AttemptAction, LateSubmission } from '../../services/teacherAttemptService'
import styles from '../../teacherExamDetailsClasses'

type Props = {
    examId: number
    rows?: LateSubmission[] | 'failed'
    students: ExamMonitorStudent[]
    cancelled: boolean
    onRefresh: () => void
}

export function TeacherLateSubmissions({ examId, rows, students, cancelled, onRefresh }: Props) {
    const [action, setAction] = useState<Extract<AttemptAction, { item: LateSubmission }> | null>(null)
    const [message, setMessage] = useState('')
    const list = Array.isArray(rows) ? rows : []
    const pending = list.filter(row => row.decision === 'pending')
    const current = list.find(row => row.late_id === action?.item.late_id)
    const changed = cancelled || !current || current.decision !== 'pending' || current.in_progress
        || current.official_digest !== action?.item.official_digest
    const names = new Map(students.map(student => [student.student_id, [student.full_name, student.class_name].filter(Boolean).join(' · ')]))
    if (!list.length && rows !== 'failed' && !action && !message) return null

    return <section className={styles.panel} aria-label="Bài nộp muộn">
        <h2><Clock3 aria-hidden="true" />Bài nộp muộn{Array.isArray(rows) && ` · ${pending.length} chờ duyệt`}</h2>
        {message && <p role="status" className={styles.notice}>{message}</p>}
        {rows === 'failed' && <p role="alert" className={styles.notice}>Chưa tải được bài nộp muộn.
            <RetryButton onClick={onRefresh} />
        </p>}
        <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {[...pending, ...list.filter(row => row.decision !== 'pending')].map(item => {
                const name = names.get(item.student_id) ?? `Học sinh #${item.student_id}`
                const time = `${item.received_at.slice(11, 19)} · ${formatDayMonthYear(item.received_at.slice(0, 10))}`
                function choose(kind: 'accept' | 'reject') {
                    setMessage('')
                    setAction({ kind, item, name: `${name} · Mã HS ${item.student_id} · Bản #${item.late_id} · ${time}` })
                }
                return <div key={item.late_id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                    <div>
                        <strong>{name} · Lượt {item.attempt_no}</strong>
                        <p className="text-slate-600">{time} · Bản #{item.late_id}</p>
                    </div>
                    {item.decision !== 'pending' ? <span>{item.decision === 'accepted' ? 'Đã chấp nhận' : 'Đã từ chối'}</span>
                        : cancelled ? <span>Kỳ thi đã hủy</span>
                        : item.in_progress ? <span>Chờ học sinh nộp lại</span>
                        : <>
                            <span>Bản chính {item.official_count} câu · Bản muộn {item.late_count} câu · Khác {item.changed_count} câu</span>
                            <div className="flex gap-2">
                                <button type="button" className="rounded-lg border border-slate-200 px-3 py-2 font-semibold text-slate-700" onClick={() => choose('reject')}>Từ chối</button>
                                <button type="button" className="rounded-lg bg-[#205da3] px-3 py-2 font-semibold text-white" onClick={() => choose('accept')}>Chấp nhận</button>
                            </div>
                        </>}
                </div>
            })}
        </div>
        {action && <TeacherAttemptDialog examId={examId} action={action} changed={changed}
            onClose={() => setAction(null)} onRefresh={onRefresh}
            onComplete={text => { setAction(null); setMessage(text); onRefresh() }} />}
    </section>
}
