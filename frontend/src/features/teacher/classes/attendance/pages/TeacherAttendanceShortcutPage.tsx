'use client'

import { RetryButton } from '../../../../../components/RetryButton'
import { teacherClassPanels } from '../../components/teacherClassPanelClasses'
import { classPanels } from '../../../../../components/materials/materialWorkspace'
import Link from 'next/link'
import { isAxiosError } from 'axios'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { getTeacherSession } from '../../../sessions/services/teacherSessionService'
import type { TeacherSessionRecord } from '../../../sessions/types/teacherSessionTypes'
import { TeacherClassesPage } from '../../overview/pages/TeacherClassesPage'
import styles from '../../components/teacherClassesPageClasses'

export function TeacherAttendanceShortcutPage({ sessionId }: { sessionId: number | null }) {
    const [liveSession, setLiveSession] = useState<TeacherSessionRecord | 'failed' | 'removed'>()
    const [retry, setRetry] = useState(0)
    const live = useLiveRevision(sessionId !== null, 'schedule', 'classes')
    const session = typeof liveSession === 'object' ? liveSession : undefined
    const failed = sessionId === null || liveSession === 'failed'

    useEffect(() => {
        if (sessionId === null) return
        const request = new AbortController()
        getTeacherSession(sessionId, request.signal).then(result => {
            if (!request.signal.aborted) setLiveSession(result.id === sessionId ? result : 'failed')
        }).catch(error => {
            if (!request.signal.aborted) setLiveSession(isAxiosError(error) && error.response?.status === 404 ? 'removed' : 'failed')
        })
        return () => request.abort()
    }, [sessionId, retry, live])

    if (session) {
        return <TeacherClassesPage key={session.classId} attendanceTarget={{ session }} />
    }

    return (
        <main id="teacher-classes-view" className={[styles.page, classPanels, teacherClassPanels].join(' ')}>
            <header className={styles.banner}>
                <Link href="/teacher-classes" className={styles.title}>Lớp học</Link>
            </header>
            <p className="class-card class-empty" role="status">
                {liveSession === 'removed' ? 'Buổi học đã hủy hoặc không còn trong lịch.'
                    : failed ? 'Không mở được điểm danh cho buổi này.' : 'Đang tải thông tin buổi học…'}
                {liveSession === 'failed' && <RetryButton onClick={() => {
                    setLiveSession(undefined)
                    setRetry(value => value + 1)
                }} />}
                {liveSession === 'removed' && <Link className="underline" href="/teacher-schedule"> Xem lịch dạy</Link>}
            </p>
        </main>
    )
}
