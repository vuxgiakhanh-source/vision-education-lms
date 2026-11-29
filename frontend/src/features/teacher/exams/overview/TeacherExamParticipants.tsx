'use client'

import { useEffect, useState } from 'react'
import { listExamMonitorStudents, type ExamMonitorStudent } from './publishedExamService'

const statusLabels = {
    submitted: 'Đã nộp',
    in_progress: 'Đang làm',
    not_started: 'Chưa vào thi',
} as const
const statuses = Object.keys(statusLabels) as (keyof typeof statusLabels)[]

function groupStatus(state: ExamMonitorStudent['state']) {
    if (state === 'auto_submitted') return 'submitted'
    if (state === 'disconnected') return 'in_progress'
    return state
}

export function TeacherExamParticipants({ examId }: { examId: number }) {
    const [students, setStudents] = useState<ExamMonitorStudent[] | null>(null)
    const [failed, setFailed] = useState(false)
    const [reload, setReload] = useState(0)
    const [filter, setFilter] = useState('')

    useEffect(() => {
        const controller = new AbortController()
        let pending = false

        async function refresh() {
            if (pending || document.visibilityState === 'hidden') return
            pending = true
            try {
                const next = await listExamMonitorStudents(examId, controller.signal)
                if (controller.signal.aborted) return
                setStudents(next)
                setFailed(false)
            } catch {
                if (!controller.signal.aborted) setFailed(true)
            } finally {
                pending = false
            }
        }

        void refresh()
        const interval = window.setInterval(refresh, 15_000)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            controller.abort()
            window.clearInterval(interval)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [examId, reload])

    const counts = { submitted: 0, in_progress: 0, not_started: 0 }
    for (const student of students ?? []) counts[groupStatus(student.state)]++
    const visible = students?.filter((student) => !filter || groupStatus(student.state) === filter) ?? []

    return (
        <div className="room-participants">
            {failed && (
                <div className="room-participants-feedback">
                    <p role="status">{students ? 'Chưa cập nhật được trạng thái học sinh.' : 'Chưa tải được danh sách học sinh.'}</p>
                    <button type="button" className="room-outline" onClick={() => setReload((value) => value + 1)}>
                        Thử lại
                    </button>
                </div>
            )}
            {students === null && !failed && <p className="room-participants-feedback">Đang tải danh sách học sinh…</p>}
            {students !== null && (
                <>
                    <div className="room-tabs room-participants-filters" role="group" aria-label="Lọc theo trạng thái làm bài">
                        <button type="button" aria-pressed={!filter} onClick={() => setFilter('')}>
                            Tất cả ({students.length})
                        </button>
                        {statuses.map((value) => (
                            <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)}>
                                {statusLabels[value]} ({counts[value]})
                            </button>
                        ))}
                    </div>
                    {visible.length ? (
                        <div className="room-participants-scroll" tabIndex={0} role="region" aria-label="Danh sách học sinh">
                            <table className="room-participants-table">
                                <caption className="sr-only">Trạng thái làm bài của học sinh</caption>
                                <thead>
                                    <tr><th scope="col">Học sinh</th><th scope="col">Trạng thái</th></tr>
                                </thead>
                                <tbody>
                                    {visible.map((student) => {
                                        const status = groupStatus(student.state)
                                        return (
                                            <tr key={student.student_id}>
                                                <th scope="row">{student.full_name}</th>
                                                <td>
                                                    <span className="room-status" data-state={status}>{statusLabels[status]}</span>
                                                    {student.state === 'disconnected' && <small>Chưa có cập nhật gần đây</small>}
                                                    {student.state === 'auto_submitted' && <small>Hệ thống đã chốt bài</small>}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                            </table>
                        </div>
                    ) : <p className="room-participants-feedback">Không có học sinh trong danh sách này.</p>}
                </>
            )}
        </div>
    )
}
