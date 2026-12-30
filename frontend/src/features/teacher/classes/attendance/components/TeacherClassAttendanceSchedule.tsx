import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import { getTeacherClassAttendanceSchedule } from '../services/teacherAttendanceService'
import { TeacherLiveClassAttendance } from './TeacherLiveClassAttendance'

type Schedule = Awaited<ReturnType<typeof getTeacherClassAttendanceSchedule>>

type Props = {
    classId: number
    initialSession?: TeacherSessionRecord
    initialSessionId?: number
    active: boolean
}

export function TeacherClassAttendanceSchedule({ classId, initialSession, initialSessionId, active }: Props) {
    const [schedule, setSchedule] = useState<Schedule | 'failed' | null>(null)
    const [selectedId, setSelectedId] = useState(initialSessionId)
    const [retry, setRetry] = useState(0)
    const live = useLiveRevision(active, 'schedule', 'classes')

    useEffect(() => {
        const request = new AbortController()
        void getTeacherClassAttendanceSchedule(classId, request.signal).then(result => {
            if (!request.signal.aborted) setSchedule(result)
        }, () => {
            if (!request.signal.aborted) setSchedule('failed')
        })
        return () => request.abort()
    }, [classId, retry, live])

    if (!schedule && !initialSession) return <p className="class-card class-empty" role="status">Đang tải lịch của lớp…</p>
    if (schedule === 'failed' && !initialSession) {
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

    const loaded = schedule && schedule !== 'failed' ? schedule : null
    const session = loaded ? loaded.sessions.find(entry => entry.id === (selectedId ?? initialSession?.id ?? loaded.defaultSessionId)) : initialSession
    if (loaded && !session && (selectedId !== undefined || initialSession)) {
        return <div className="class-card" role="status">Buổi đã chọn không còn trong lịch lớp.
            {loaded.sessions.length > 0 && <button type="button" className="attendance-control"
                onClick={() => setSelectedId(loaded.defaultSessionId ?? loaded.sessions[0].id)}>Xem buổi khác</button>}
        </div>
    }
    if (!session) return <p className="class-card class-empty">Lớp chưa có buổi học trong lịch.</p>

    return <TeacherLiveClassAttendance key={session.id} session={session} active={active}
        navigation={loaded ? { sessions: loaded.sessions, onSelect: setSelectedId } : undefined} />
}
