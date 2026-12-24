import { summaryArrow } from '../../../../components/selectArrowClasses'
import { RetryButton } from '../../../../components/RetryButton'
import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { formatExamScore, scoreFormat } from '../../../../lib/score'
import { getStudentResults, type StudentResults } from '../services/studentResultsService'

function points(value: number | null) {
    return value === null ? '—' : scoreFormat.format(value) + '/10'
}

export function TeacherStudentResults({ studentId }: { studentId: number }) {
    const [data, setData] = useState<StudentResults>()
    const [failed, setFailed] = useState(false)
    const [retry, setRetry] = useState(0)
    const live = useLiveRevision(true, 'reports', 'classes')
    useEffect(() => {
        const controller = new AbortController()
        getStudentResults(studentId, controller.signal).then(result => {
            if (!controller.signal.aborted) {
                setData(result)
                setFailed(false)
            }
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [studentId, retry, live])

    if (failed) return <p className="profile-panel-copy" role="alert">Không tải được kết quả.{' '}
        <RetryButton onClick={() => { setFailed(false); setRetry(v => v + 1) }} />
    </p>
    if (!data) return <p className="profile-panel-copy">Đang tải kết quả…</p>
    if (!data.attempts.length) return <p className="profile-panel-copy">Chưa có lượt thi trong các kỳ thi bạn đã phát hành.</p>

    const current = data.attempts.filter(a => a.current_grade)
    const previous = data.attempts.filter(a => !a.current_grade)
    const classes = new Map(previous.map(a => [a.class_id, a.class_name ?? 'Bài thi giao riêng']))
    const attempts = (items: StudentResults['attempts']) => (
        <ol>
            {items.map(a => {
                const date = a.submitted_at ?? a.started_at
                return <li key={a.exam_id + '-' + a.attempt_no}>
                    <div>
                        <strong>{a.title}</strong>
                        <div>{a.status === 'missing' ? 'Không nộp' : `Lượt ${a.attempt_no}`} · {date.slice(0, 10).split('-').reverse().join('/')} · {date.slice(11, 16)}</div>
                        {!a.latest && <span>Lượt cũ · Không tính điểm</span>}
                        {a.status === 'auto_submitted' && <span>Hệ thống nộp</span>}
                    </div>
                    <div>
                        <strong>{a.status === 'in_progress' ? 'Đang làm' : a.normalized === null ? 'Chưa có điểm' : points(a.normalized)}</strong>
                        {a.max_score !== null && a.normalized !== null && a.max_score !== 10 && <div>Gốc {formatExamScore(a)}</div>}
                    </div>
                </li>
            })}
        </ol>
    )
    return <section className="student-results">
        <h3>Kết quả khối hiện tại</h3>
        <dl className="profile-facts">
            <div><dt>Kỳ tính điểm</dt><dd>{data.counted}</dd></div>
            <div><dt>Trung bình</dt><dd>{points(data.average)}</dd></div>
            <div><dt>Cao nhất</dt><dd>{points(data.highest)}</dd></div>
        </dl>
        {data.needs_attention && <p className="profile-alert">Cần chú ý · 2 bài liên tiếp dưới 7 điểm</p>}
        <p>Mỗi kỳ thi bạn phát hành chỉ tính lượt mới nhất nếu đã có điểm. Kỳ đã đóng mà em không làm tính 0 điểm.</p>
        {current.length ? attempts(current) : <p>Chưa có lượt thi ở khối hiện tại.</p>}
        {classes.size > 0 && <h3>Lịch sử các khối trước</h3>}
        {Array.from(classes, ([id, name]) => {
            const records = previous.filter(a => a.class_id === id)
            return <details key={id ?? 'individual'}>
                <summary className={`${summaryArrow} py-2 font-semibold`}>{name}{records[0].grade && ` · Khối ${records[0].grade}`} · {records.length} lượt</summary>
                {attempts(records)}
            </details>
        })}
    </section>
}
