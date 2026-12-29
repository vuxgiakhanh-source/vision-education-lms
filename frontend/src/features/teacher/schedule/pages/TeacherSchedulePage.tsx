'use client'

import { RetryButton } from '../../../../components/RetryButton'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { AssistantShiftDialog } from '../shift_transfers/components/AssistantShiftDialog'
import { useTeacherScheduleData } from '../services/useTeacherScheduleData'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { isAxiosError } from 'axios'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { addCalendarDays, formatCenterDate } from '../../../../lib/date'
import { getTeacherSession } from '../../sessions/services/teacherSessionService'
import { TeacherSessionAdjustmentDialog } from '../../sessions/components/TeacherSessionAdjustmentDialog'
import { TeacherSessionDialog } from '../../sessions/components/TeacherSessionDialog'
import { toScheduledTeacherSession } from '../services/teacherScheduleSession'
import type { TeacherSession } from '../types/teacherScheduleTypes'
import { TeacherUpcomingSessionCard } from '../upcoming/components/TeacherUpcomingSessionCard'
import { getTeacherUpcomingSession } from '../upcoming/services/teacherUpcomingSessionService'
import type { TeachingSlot } from '../../sessions/types/teacherSessionTypes'
import { TeacherInsertLessonDialog } from '../../classes/sessions/components/TeacherInsertLessonDialog'
import { TeacherWeeklyGrid } from '../weekly/components/TeacherWeeklyGrid'
import { getTeacherWeeklySchedule } from '../weekly/services/teacherWeeklyScheduleService'
import styles from '../components/teacherScheduleClasses'

function loadUpcoming(_date: string, signal: AbortSignal) {
    return getTeacherUpcomingSession(signal)
}

function mondayOf(date: string): string {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay()
    return addCalendarDays(date, -((weekday + 6) % 7))
}

export function TeacherSchedulePage({ initialDate, initialSessionId }: {
    initialDate?: string
    initialSessionId?: number
}) {
    const today = formatCenterDate(new Date())
    const [slot, setSlot] = useState<TeachingSlot>()
    const [chosenWeek, setWeekStart] = useState<string>()
    const weekStart = chosenWeek ?? mondayOf(initialDate ?? today)
    const [selectedId, setSelectedId] = useState<number | null>(initialSessionId ?? null)
    const [detail, setDetail] = useState<TeacherSession>()
    const [detailError, setDetailError] = useState(false)
    const detailRevision = useLiveRevision(selectedId !== null, 'schedule', 'classes')
    const [scheduleRevision, setScheduleRevision] = useState(0)
    const [savedNotice, setSavedNotice] = useState('')
    const assistant = useAuthProfile()?.role === 'teaching_assistant'
    const scheduleMain = useRef<HTMLElement>(null)

    const weekly = useTeacherScheduleData(false, weekStart, getTeacherWeeklySchedule, scheduleRevision)
    const upcoming = useTeacherScheduleData(false, today, loadUpcoming, scheduleRevision)
    const week = weekly.data

    useEffect(() => {
        if (selectedId === null) return
        const controller = new AbortController()
        getTeacherSession(selectedId, controller.signal)
            .then(data => {
                if (controller.signal.aborted) return
                setDetailError(false)
                setWeekStart(mondayOf(data.date))
                setDetail(toScheduledTeacherSession(data))
            })
            .catch(reason => {
                if (!controller.signal.aborted) {
                    setDetailError(true)
                    if (isAxiosError(reason) && [403, 404].includes(reason.response?.status ?? 0)) {
                        setDetail(undefined)
                        setSelectedId(null)
                    }
                }
            })
        return () => controller.abort()
    }, [detailRevision, selectedId, scheduleRevision])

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
        selectSession(null)
        setWeekStart(date)
    }

    function reloadSchedule(message = '') {
        selectSession(null)
        setSavedNotice(message)
        setScheduleRevision(revision => revision + 1)
    }

    const displayedWeek = week?.weekStart === weekStart ? week : undefined
    const sessions = displayedWeek?.sessions ?? []
    const selected = detail?.id === selectedId ? detail : undefined
    const notice = weekly.failed ? <>
            {week ? 'Chưa cập nhật được lịch tuần. Lịch đang hiển thị có thể đã cũ.' : 'Không tải được lịch của tuần đã chọn.'}{' '}
            <RetryButton onClick={weekly.retry} />
        </>
        : detailError ? selectedId === null ? 'Buổi dạy không còn trong lịch hoặc không thể truy cập.'
            : <>Chưa cập nhật được buổi dạy. <RetryButton onClick={() => setScheduleRevision(n => n + 1)} /></>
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
                nextSessionId={upcoming.data?.id}
                notice={notice}
                onWeekChange={changeWeek}
                onAddSlot={!assistant && displayedWeek && !weekly.failed ? setSlot : undefined}
                onSelectSession={session => {
                    if (session.id !== selectedId) selectSession(session.id)
                }}
            />
            {slot && <TeacherInsertLessonDialog slot={slot} onClose={() => setSlot(undefined)}
                onAdded={message => { setSlot(undefined); reloadSchedule(message) }}/>}
            <div className={styles.rail}>
                <TeacherUpcomingSessionCard session={upcoming.data} loadError={upcoming.failed} onRetry={upcoming.retry} />
                {assistant && <AssistantShiftDialog />}
            </div>
            {selected && (assistant ? (
                <TeacherSessionDialog session={selected} onClose={() => selectSession(null)}
                    showClassDetails={false}
                    actions={<Link href={'/teacher-classes?attendance=' + selected.id}
                        className="inline-block rounded-[10px] bg-[#235e9f] px-4 py-2 hover:bg-[#174c85] font-semibold text-white">
                        {selected.duty === 'cover' || selected.duty === 'swap' ? 'Điểm danh và nhập điểm' : 'Điểm danh buổi học'}
                    </Link>} />
            ) : (
                <TeacherSessionAdjustmentDialog
                    key={selected.id + ':' + selected.startsAt + ':' + selected.timeRange}
                    session={selected}
                    onClose={() => selectSession(null)}
                    onSaved={reloadSchedule}
                    onReload={reloadSchedule}
                />
            ))}
        </main>
    )
}
