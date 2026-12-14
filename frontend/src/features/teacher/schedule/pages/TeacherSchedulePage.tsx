'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { addCalendarDays, formatCenterDate } from '../../../../lib/date'
import { useTeacherClassPreview } from '../../classes/components/TeacherClassPreviewProvider'
import { getTeacherSession } from '../../sessions/services/teacherSessionService'
import { TeacherSessionAdjustmentDialog } from '../../sessions/components/TeacherSessionAdjustmentDialog'
import { TeacherSessionDialog } from '../../sessions/components/TeacherSessionDialog'
import { toScheduledTeacherSession } from '../services/teacherScheduleSession'
import type { TeacherSession } from '../types/teacherScheduleTypes'
import { TeacherUpcomingSessionCard } from '../upcoming/components/TeacherUpcomingSessionCard'
import { getTeacherUpcomingSession } from '../upcoming/services/teacherUpcomingSessionService'
import { TeacherWeeklyGrid } from '../weekly/components/TeacherWeeklyGrid'
import { getTeacherWeeklySchedule, type TeacherWeeklySchedule } from '../weekly/services/teacherWeeklyScheduleService'
import styles from '../components/TeacherSchedule.module.css'

function mondayOf(date: string): string {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    return addCalendarDays(date, -((weekday + 6) % 7))
}

type TeacherSchedulePreview = TeacherWeeklySchedule & {
    today: string
    upcoming: TeacherSession | null
}

export function TeacherSchedulePage({ preview, initialDate, initialSessionId }: {
    preview?: TeacherSchedulePreview
    initialDate?: string
    initialSessionId?: number
}) {
    const today = preview?.today ?? formatCenterDate(new Date())
    const { classes } = useTeacherClassPreview()
    const [chosenWeek, setWeekStart] = useState<string>()
    const newestClassDate = preview ? classes.findLast(entry => entry.schedule?.length)?.schedule?.[0]?.date : undefined
    const firstWeekDate = initialDate ?? newestClassDate
    const weekStart = chosenWeek ?? (firstWeekDate ? mondayOf(firstWeekDate) : preview?.weekStart ?? mondayOf(today))
    const [week, setWeek] = useState<TeacherWeeklySchedule>()
    const [weekError, setWeekError] = useState(false)
    const [nextSession, setNextSession] = useState<TeacherSession | null>()
    const [upcomingError, setUpcomingError] = useState(false)
    const [selectedId, setSelectedId] = useState<number | null>(initialSessionId ?? null)
    const [detail, setDetail] = useState<TeacherSession>()
    const [detailError, setDetailError] = useState(false)
    const [scheduleRevision, setScheduleRevision] = useState(0)
    const [savedNotice, setSavedNotice] = useState('')
    const scheduleMain = useRef<HTMLElement>(null)

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        getTeacherWeeklySchedule(weekStart, controller.signal)
            .then(data => {
                if (!controller.signal.aborted) setWeek(data)
            })
            .catch(() => {
                if (!controller.signal.aborted) setWeekError(true)
            })
        return () => controller.abort()
    }, [preview, weekStart, scheduleRevision])

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        getTeacherUpcomingSession(controller.signal)
            .then(data => {
                if (!controller.signal.aborted) setNextSession(data)
            })
            .catch(() => {
                if (!controller.signal.aborted) setUpcomingError(true)
            })
        return () => controller.abort()
    }, [preview, scheduleRevision])

    useEffect(() => {
        if (preview || selectedId === null) return
        const controller = new AbortController()
        getTeacherSession(selectedId, controller.signal)
            .then(data => {
                if (controller.signal.aborted) return
                if (selectedId === initialSessionId) setWeekStart(mondayOf(data.date))
                setDetail(toScheduledTeacherSession(data))
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setDetailError(true)
                    setSelectedId(null)
                }
            })
        return () => controller.abort()
    }, [initialSessionId, preview, selectedId])

    useEffect(() => {
        if (scheduleRevision > 0) scheduleMain.current?.focus()
    }, [scheduleRevision])

    function selectSession(id: number | null) {
        if (initialSessionId !== undefined && id !== initialSessionId) {
            const url = new URL(window.location.href)
            if (url.searchParams.has('session')) {
                url.searchParams.delete('session')
                window.history.replaceState(null, '', url)
            }
        }
        setDetail(undefined)
        setDetailError(false)
        setSelectedId(id)
    }

    function changeWeek(date: string) {
        setSavedNotice('')
        setWeek(undefined)
        setWeekError(false)
        selectSession(null)
        setWeekStart(date)
    }

    function reloadSchedule(message = '') {
        selectSession(null)
        setSavedNotice(message)
        setWeek(undefined)
        setWeekError(false)
        setNextSession(undefined)
        setUpcomingError(false)
        setScheduleRevision(revision => revision + 1)
    }

    const endOfWeek = addCalendarDays(weekStart, 7)
    const previewWeek = preview ? {
        weekStart,
        sessions: [
            ...preview.sessions,
            ...classes.flatMap(entry => entry.schedule?.map(toScheduledTeacherSession) ?? []),
        ].filter(session => session.date >= weekStart && session.date < endOfWeek)
            .sort((first, second) => first.startsAt.localeCompare(second.startsAt) || first.id - second.id),
    } : undefined
    const displayedWeek = previewWeek ?? (week?.weekStart === weekStart ? week : undefined)
    const sessions = displayedWeek?.sessions ?? []
    const selected = preview ? sessions.find(session => session.id === selectedId) : detail?.id === selectedId ? detail : undefined
    const notice = preview ? (
        <>
            {selectedId !== null && !selected ? 'Không tìm thấy buổi dạy trong tuần mẫu.' : sessions.length ? 'Đang xem lịch mẫu.' : 'Tuần này chưa có lịch mẫu.'}{' '}
            <Link href="/teacher-schedule?live=1" className="font-semibold underline underline-offset-2">Xem lịch thật</Link>
        </>
    )
        : weekError ? 'Không tải được lịch của tuần đã chọn.'
        : detailError ? 'Không mở được buổi dạy. Vui lòng thử lại.'
        : selectedId !== null && !selected ? 'Đang tải chi tiết buổi dạy…'
        : savedNotice ? savedNotice
        : !displayedWeek ? 'Đang tải lịch dạy…'
        : sessions.length === 0 ? 'Tuần này chưa có lịch dạy.'
        : undefined

    return (
        <main ref={scheduleMain} tabIndex={-1} aria-labelledby="teacher-schedule-title" className={styles.page}>
            <TeacherWeeklyGrid
                weekStart={weekStart}
                highlightedDate={today}
                sessions={sessions}
                notice={notice}
                onWeekChange={changeWeek}
                onSelectSession={session => {
                    if (session.id !== selectedId) selectSession(session.id)
                }}
            />
            <TeacherUpcomingSessionCard session={preview ? preview.upcoming : nextSession} loadError={upcomingError} />
            {selected && (preview ? (
                <TeacherSessionDialog session={selected} onClose={() => selectSession(null)} />
            ) : (
                <TeacherSessionAdjustmentDialog
                    session={selected}
                    sessions={sessions}
                    onClose={() => selectSession(null)}
                    onSaved={reloadSchedule}
                    onReload={reloadSchedule}
                />
            ))}
        </main>
    )
}
