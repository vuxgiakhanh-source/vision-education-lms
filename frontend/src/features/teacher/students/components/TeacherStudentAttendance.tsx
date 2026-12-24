import { summaryArrow } from '../../../../components/selectArrowClasses'
import { RetryButton } from '../../../../components/RetryButton'
import { useEffect, useState } from 'react'
import { formatDayMonthYear } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { getStudentAttendanceHistory, type StudentAttendanceHistory } from '../services/studentAttendanceHistoryService'

function dateLabel(value: string) {
    return `${formatDayMonthYear(value.slice(0, 10))} · ${value.slice(11, 16)}`
}

export function TeacherStudentAttendance({ studentId }: { studentId: number }) {
    const [history, setHistory] = useState<StudentAttendanceHistory>()
    const [failed, setFailed] = useState(false)
    const [retry, setRetry] = useState(0)
    const [expanded, setExpanded] = useState(false)
    const live = useLiveRevision(true, 'reports', 'classes')
    useEffect(() => {
        const controller = new AbortController()
        getStudentAttendanceHistory(studentId, controller.signal).then(data => {
            if (!controller.signal.aborted) {
                setHistory(data)
                setFailed(false)
            }
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [studentId, retry, live])

    if (failed) return <p className="profile-panel-copy" role="alert">Không tải được lịch sử chuyên cần.{' '}
        <RetryButton onClick={() => { setFailed(false); setRetry(value => value + 1) }} />
    </p>
    if (!history) return <p className="profile-panel-copy" role="status">Đang tải lịch sử chuyên cần…</p>
    const current = history.sessions.filter(session => session.current_grade)
    const previous = history.sessions.filter(session => !session.current_grade)
    const classes = new Map(previous.map(session => [session.class_id, session.class_name]))
    return <div className="profile-attendance">
        <h3>Chuyên cần khối hiện tại</h3>
        <dl className="profile-facts">
            <div><dt>Chuyên cần</dt><dd>{history.percent === null ? '—' : `${history.percent}%`}</dd></div>
            <div><dt>Có mặt</dt><dd>{history.present}</dd></div>
            <div><dt>Vắng</dt><dd>{history.absent}</dd></div>
        </dl>
        {current.length > history.present + history.absent &&
            <p>Tỷ lệ tính một kết quả cho mỗi buổi, kể cả khi em học bài đó ở nhiều ca.</p>}
        {history.absence_warning && <p className="profile-alert">Cần chú ý · Vắng 2 buổi liên tiếp.</p>}
        <ul className="roster-records profile-records" aria-label="Lịch sử điểm danh">
            {current.slice(0, expanded ? undefined : 5).map(session => <li key={session.session_id}>
                <span>{session.class_name} · {dateLabel(session.starts_at)}</span>
                <span className="roster-record-state" data-status={session.present ? 'present' : 'absent'}>{session.present ? 'Có mặt' : 'Vắng'}</span>
            </li>)}
            {!current.length && <li className="class-empty">Chưa có kết quả điểm danh.</li>}
        </ul>
        {current.length > 5 && <button type="button" className="profile-more" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
            {expanded ? 'Thu gọn lịch sử' : 'Xem đầy đủ lịch sử'}
        </button>}
        {classes.size > 0 && <h3>Lịch sử các khối trước</h3>}
        {Array.from(classes, ([id, name]) => {
            const records = previous.filter(session => session.class_id === id)
            return <details key={id}>
                <summary className={`${summaryArrow} py-2 font-semibold`}>{name} · Khối {records[0].grade} · {records.length} buổi</summary>
                <ul className="roster-records profile-records">
                    {records.map(session => <li key={session.session_id}>
                        <span>{dateLabel(session.starts_at)}</span>
                        <span className="roster-record-state" data-status={session.present ? 'present' : 'absent'}>{session.present ? 'Có mặt' : 'Vắng'}</span>
                    </li>)}
                </ul>
            </details>
        })}
        <h3>Lịch sử đổi ca và chuyển lớp</h3>
        {history.moves.length ? <ul className="roster-records profile-records">
            {history.moves.map((move, index) => <li key={`${move.kind}-${move.at}-${index}`}>
                <span>{move.from_class} → {move.to_class}<br />{dateLabel(move.at)}</span>
                <span className="roster-record-state">{move.kind === 'temporary' ? 'Đổi ca' : 'Chuyển lớp'}</span>
            </li>)}
        </ul> : <p>Chưa có lịch sử đổi ca hoặc chuyển lớp.</p>}
    </div>
}
