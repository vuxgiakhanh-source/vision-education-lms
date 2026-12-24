import { RetryButton } from '../../../../../components/RetryButton'
import { useEffect, useState } from 'react'
import { getTeacherClassAttendanceSchedule } from '../../attendance/services/teacherAttendanceService'
import { getCancelledSessions } from '../../../sessions/makeup_session/services/makeupSessionService'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import type { ClassSessionPreview } from '../types/classSessionPreview'
import { TeacherClassSessions } from './TeacherClassSessions'

export function TeacherScheduledSessions({ id, className, ended, onChange }: {
    id: number
    className: string
    ended: boolean
    onChange: () => void
}) {
    const [sessions, setSessions] = useState<ClassSessionPreview[]>()
    const [cancelled, setCancelled] = useState<TeacherSessionRecord[]>([])
    const [failed, setFailed] = useState(false)
    const [retry, setRetry] = useState(0)
    useEffect(() => {
        const controller = new AbortController()
        Promise.all([
            getTeacherClassAttendanceSchedule(id, controller.signal),
            getCancelledSessions(id, className, controller.signal),
        ]).then(([data, cancelledLessons]) => {
            if (controller.signal.aborted) return
            setCancelled(cancelledLessons)
            const now = Date.now()
            setSessions(data.sessions.map((session, index) => ({
                ...session, owner: 'db-' + id, week: 'Buổi ' + (session.teachingWeek ?? index + 1),
                state: now < Date.parse(session.startsAt) ? 'upcoming' : now < Date.parse(session.endsAt) ? 'live' : 'past',
            })))
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true)
        })
        return () => controller.abort()
    }, [id, className, retry])
    if (failed) return <p role="alert" className="class-card">Không tải được lịch.{' '}
        <RetryButton onClick={() => { setFailed(false); setRetry(n => n + 1) }} />
    </p>
    if (!sessions) return <p role="status" className="class-card">Đang tải lịch học…</p>
    return <TeacherClassSessions classId={'db-' + id} createdSessions={sessions} cancelled={cancelled}
        addToClassId={ended ? undefined : id} onChanged={() => {
            setRetry(n => n + 1)
            onChange()
        }} />
}
