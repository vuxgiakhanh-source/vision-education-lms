'use client'

import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useEffect, useRef, useState } from 'react'
import { addCalendarDays, formatCenterDate, parseCenterDateTime } from '../../../../lib/date'
import { StudentScheduleTransferButton } from '../components/StudentScheduleTransferButton'
import { StudentPermanentTransferFlow } from '../permanent_transfers/StudentPermanentTransferFlow'
import type { PermanentTransferResult } from '../permanent_transfers/services/permanentTransferService'
import { StudentPendingTransferConfirmations } from '../temporary_transfers/StudentPendingTransferConfirmations'
import { StudentUpcomingSessionCard } from '../upcoming/components/StudentUpcomingSessionCard'
import type { PendingTemporaryTransfer } from '../temporary_transfers/services/temporaryTransferService'
import type { UpcomingSession } from '../upcoming/services/upcomingScheduleService'
import { StudentWeeklyGrid } from '../weekly/components/StudentWeeklyGrid'
import { weeklyScheduleService } from '../weekly/services/weeklyScheduleService'
import type { WeeklyPreview, WeeklySchedule } from '../weekly/types/weeklyScheduleTypes'
import styles from '../StudentSchedule.module.css'

export function StudentSchedulePage({ preview, initialDate }: { preview?: WeeklyPreview; initialDate?: string }) {
    const [scheduleRevision, setScheduleRevision] = useState(0)
    const live = useLiveRevision(!preview, 'schedule', 'personal', 'classes')
    const [today, setToday] = useState(() => formatCenterDate(new Date()))
    const [selectedDate, setSelectedDate] = useState(() => preview?.weekStart ?? initialDate ?? today)
    const [week, setWeek] = useState<WeeklySchedule | null>(null)
    const [weeklyError, setWeeklyError] = useState<string>()
    const [upcoming, setUpcoming] = useState<UpcomingSession | null>()
    const [upcomingError, setUpcomingError] = useState(false)
    const [pending, setPending] = useState<PendingTemporaryTransfer[]>([])
    const [isPermanentTransferOpen, setIsPermanentTransferOpen] = useState(false)
    const [permanentTransferNotice, setPermanentTransferNotice] = useState('')
    const scheduleContent = useRef<HTMLDivElement>(null)
    const permanentTransferOpened = useRef(false)

    useEffect(() => {
        let midnightTimer = window.setTimeout(syncToday, 0)

        function syncToday() {
            window.clearTimeout(midnightTimer)
            const now = new Date()
            const centerDate = formatCenterDate(now)
            setToday(centerDate)
            const nextMidnight = parseCenterDateTime(`${addCalendarDays(centerDate, 1)}T00:00`)
            midnightTimer = window.setTimeout(syncToday, nextMidnight - now.getTime())
        }

        function syncWhenVisible() {
            if (document.visibilityState === 'visible') syncToday()
        }

        function refreshOnFocus() {
            syncToday()
            if (!preview) setScheduleRevision(revision => revision + 1)
        }

        window.addEventListener('focus', refreshOnFocus)
        document.addEventListener('visibilitychange', syncWhenVisible)
        return () => {
            window.clearTimeout(midnightTimer)
            window.removeEventListener('focus', refreshOnFocus)
            document.removeEventListener('visibilitychange', syncWhenVisible)
        }
    }, [preview])

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        weeklyScheduleService.getOverview(selectedDate, controller.signal)
            .then(data => {
                if (controller.signal.aborted) return
                setWeek(data.week)
                setUpcoming(data.upcoming)
                setPending(data.pending)
                setWeeklyError(undefined)
                setUpcomingError(false)
            })
            .catch(() => {
                if (controller.signal.aborted) return
                setWeeklyError('Không tải được lịch của tuần đã chọn')
                setUpcoming(undefined)
                setUpcomingError(true)
            })
        return () => controller.abort()
    }, [preview, scheduleRevision, selectedDate, live])

    function refreshSchedule() {
        setUpcoming(undefined)
        setUpcomingError(false)
        setScheduleRevision(revision => revision + 1)
    }

    useEffect(() => {
        if (isPermanentTransferOpen) permanentTransferOpened.current = true
        else if (permanentTransferOpened.current) scheduleContent.current?.focus()
    }, [isPermanentTransferOpen])

    function completePermanentTransfer(result: PermanentTransferResult) {
        const scheduleNotice = result.first_session ? '' : ' Lớp mới chưa có lịch học.'
        setPermanentTransferNotice(`Đã chuyển sang lớp ${result.new_class.class_name}.${scheduleNotice}`)
        setWeek(null)
        setIsPermanentTransferOpen(false)
        refreshSchedule()
    }

    const displayedWeek = preview && selectedDate !== preview.weekStart
        ? { weekStart: selectedDate, sessions: [] }
        : preview ?? week

    return (
        <>
            {isPermanentTransferOpen ? (
                <StudentPermanentTransferFlow
                    upcoming={upcoming}
                    upcomingError={upcomingError}
                    onExit={() => setIsPermanentTransferOpen(false)}
                    onRefreshSchedule={refreshSchedule}
                    onSuccess={completePermanentTransfer}
                />
            ) : (
                <div ref={scheduleContent} tabIndex={-1} className={styles.schedule}>
                    <p role="status" className={permanentTransferNotice ? 'rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900' : 'sr-only'}>
                        {permanentTransferNotice}
                    </p>
                    {!preview && (
                        <StudentPendingTransferConfirmations
                            transfers={pending}
                            loadError={upcomingError}
                            onRefresh={refreshSchedule}
                            onResolved={id => {
                                setPending(rows => rows.filter(row => row.original_session_id !== id))
                                refreshSchedule()
                            }}
                        />
                    )}
                    <div className={styles.sections}>
                        <StudentWeeklyGrid
                            week={displayedWeek}
                            today={preview?.today ?? today}
                            onWeekChange={days => {
                                setWeek(null)
                                setWeeklyError(undefined)
                                setSelectedDate(date => addCalendarDays(date, days))
                            }}
                            loadError={weeklyError}
                        />
                        <aside className={styles.rail} aria-label="Buổi học và đổi lịch">
                            <StudentUpcomingSessionCard session={preview ? preview.upcoming ?? null : upcoming} loadError={upcomingError} />
                            <StudentScheduleTransferButton
                                onRefreshSchedule={preview ? undefined : refreshSchedule}
                                onOpenPermanentTransfer={preview ? undefined : () => {
                                    setPermanentTransferNotice('')
                                    setIsPermanentTransferOpen(true)
                                }}
                            />
                        </aside>
                    </div>
                </div>
            )}
        </>
    )
}
