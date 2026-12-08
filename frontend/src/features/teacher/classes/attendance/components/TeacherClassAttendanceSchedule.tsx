import { useEffect, useId, useState } from 'react'
import { formatLessonDate } from '../../../sessions/components/TeacherSessionDialog'
import { getTeacherClassAttendanceSchedule } from '../services/teacherAttendanceService'
import { TeacherLiveClassAttendance } from './TeacherLiveClassAttendance'
import './TeacherClassAttendance.css'

type Schedule = Awaited<ReturnType<typeof getTeacherClassAttendanceSchedule>>

export function TeacherClassAttendanceSchedule({ classId }: { classId: number }) {
    const [schedule, setSchedule] = useState<Schedule | 'failed' | null>(null)
    const [selectedId, setSelectedId] = useState<number>()
    const [retry, setRetry] = useState(0)
    const selectId = useId()

    useEffect(() => {
        const request = new AbortController()
        void getTeacherClassAttendanceSchedule(classId, request.signal).then(result => {
            if (!request.signal.aborted) setSchedule(result)
        }, () => {
            if (!request.signal.aborted) setSchedule('failed')
        })
        return () => request.abort()
    }, [classId, retry])

    if (!schedule) return <p className="class-card class-empty" role="status">Đang tải lịch của lớp…</p>
    if (schedule === 'failed') {
        return (
            <div className="class-card">
                <p className="class-empty" role="alert">Không tải được lịch của lớp.</p>
                <button type="button" className="attendance-control" onClick={() => {
                    setSchedule(null)
                    setRetry(current => current + 1)
                }}>Tải lại lịch</button>
            </div>
        )
    }

    const session = schedule.sessions.find(entry => entry.id === (selectedId ?? schedule.defaultSessionId))
    if (!session) return <p className="class-card class-empty">Lớp chưa có buổi học trong lịch.</p>

    return (
        <div className="attendance-workspace">
            <div className="class-card attendance-session-picker">
                <label htmlFor={selectId}>Buổi học</label>
                <select id={selectId} className="attendance-control" value={session.id} onChange={event => setSelectedId(Number(event.target.value))}>
                    {schedule.sessions.map(entry => (
                        <option key={entry.id} value={entry.id}>
                            {entry.teachingWeek ? `Tuần ${entry.teachingWeek} · ` : ''}{formatLessonDate(entry.date)} · {entry.timeRange}
                        </option>
                    ))}
                </select>
            </div>
            <TeacherLiveClassAttendance key={session.id} session={session} />
        </div>
    )
}
