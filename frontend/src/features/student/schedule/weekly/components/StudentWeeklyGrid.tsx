import { Fragment, useLayoutEffect, useRef } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, MoveHorizontal } from 'lucide-react'
import { addCalendarDays, formatDayMonth, formatWeekLabel } from '../../../../../lib/date'
import type { WeeklySchedule } from '../types/weeklyScheduleTypes'
import { StudentWeeklySessionCard } from './StudentWeeklySessionCard'
import styles from '../../StudentSchedule.module.css'

const WEEK_DAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']
const SHIFT_ROWS = [
    {
        id: 'morning',
        label: 'Ca 1 · Sáng',
        icon: (
            <svg viewBox="0 0 32 32" className={styles.shiftIcon} fill="none" aria-hidden="true">
                <path d="M16 6V8.5M9.5 8.8L11.2 10.5M22.5 8.8L20.8 10.5M5.8 15H8.3M23.7 15H26.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M10.5 19C10.5 15.962 12.962 13.5 16 13.5C19.038 13.5 21.5 15.962 21.5 19H10.5Z" fill="currentColor" />
                <path d="M6.5 20.5H25.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M10 24.5H22" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
        ),
    },
    {
        id: 'afternoon',
        label: 'Ca 2 · Chiều',
        icon: (
            <svg viewBox="0 0 32 32" className={styles.shiftIcon} fill="none" aria-hidden="true">
                <circle cx="16" cy="16" r="5.5" fill="currentColor" />
                <path d="M16 5.5V8M16 24V26.5M5.5 16H8M24 16H26.5M8.6 8.6L10.4 10.4M21.6 21.6L23.4 23.4M23.4 8.6L21.6 10.4M10.4 21.6L8.6 23.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
        ),
    },
    {
        id: 'evening',
        label: 'Ca 3 · Tối',
        icon: (
            <svg viewBox="0 0 32 32" className={styles.shiftIcon} fill="none" aria-hidden="true">
                <path d="M22.8 20.3C21.5 20.9 20 21.2 18.5 21.2C13.1 21.2 8.8 16.9 8.8 11.5C8.8 9.8 9.2 8.2 10 6.8C7.1 8.3 5.2 11.3 5.2 14.7C5.2 19.7 9.3 23.8 14.3 23.8C18 23.8 21.2 21.6 22.6 18.4C22.7 19 22.8 19.7 22.8 20.3Z" fill="currentColor" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
        ),
    },
]

type Props = {
    week: WeeklySchedule | null
    today: string
    onWeekChange: (days: number) => void
    loadError?: string
}

export function StudentWeeklyGrid({ week, today, onWeekChange, loadError }: Props) {
    const weekStart = week?.weekStart
    const grid = useRef<HTMLDivElement>(null)
    useLayoutEffect(() => {
        const el = grid.current
        if (!el || !weekStart) return
        const current = el.querySelector<HTMLElement>('[aria-current="date"]')
        if (!current) {
            el.scrollLeft = 0
            return
        }
        const positionToday = () => {
            const pinned = el.firstElementChild?.clientWidth ?? 0
            const left = current.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft
            el.scrollLeft = Math.max(0, left - (el.clientWidth + pinned - current.offsetWidth) / 2)
        }
        positionToday()
        const observer = new ResizeObserver(positionToday)
        observer.observe(el)
        return () => observer.disconnect()
    }, [weekStart, today])

    const days = WEEK_DAYS.map((label, index) => ({
        label,
        date: weekStart ? addCalendarDays(weekStart, index) : undefined,
    }))

    return (
        <section className={styles.weekly}>
            <header className={styles.weekHeader}>
                <div className="flex items-center gap-2.5">
                    <div className={styles.titleIcon}>
                        <CalendarDays aria-hidden="true" className="size-[18px]" strokeWidth={2.2} />
                    </div>
                    <h1>Lịch học</h1>
                </div>
                <div className={styles.weekNavigation}>
                    <button
                        type="button"
                        aria-label="Tuần trước"
                        className={styles.weekNavButton}
                        onClick={() => onWeekChange(-7)}
                    >
                        <ChevronLeft className="size-4" strokeWidth={2.2} />
                    </button>
                    <span className={styles.weekLabel}>{weekStart ? formatWeekLabel(weekStart) : ''}</span>
                    <button
                        type="button"
                        aria-label="Tuần sau"
                        className={styles.weekNavButton}
                        onClick={() => onWeekChange(7)}
                    >
                        <ChevronRight className="size-4" strokeWidth={2.2} />
                    </button>
                </div>
            </header>
            {loadError ? <p role="alert" className={`${styles.weekMessage} rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700`}>{loadError}</p> : null}
            <p className={`${styles.weekMessage} ${styles.scrollHint}`}>
                <MoveHorizontal aria-hidden="true" className="size-3.5 shrink-0" />
                Cuộn ngang để xem các ngày còn lại
            </p>
            <div
                ref={grid}
                role="region"
                aria-label="Lưới lịch theo tuần"
                tabIndex={0}
                className={styles.weekGrid}
            >
                <div className={`${styles.day} sticky left-0 z-10`}></div>
                {days.map(({ label, date }) => (
                    <div
                        key={label}
                        aria-current={date === today ? 'date' : undefined}
                        className={styles.day}
                    >
                        <span className={styles.dayName}>{label}</span>
                        <span className={styles.dayDate}>
                            {date ? formatDayMonth(date) : ''}
                        </span>
                    </div>
                ))}
                {SHIFT_ROWS.map(shift => (
                    <Fragment key={shift.id}>
                        <div className={styles.shift} data-shift={shift.id}>
                            {shift.icon}
                            <span className={styles.shiftLabel}>{shift.label}</span>
                        </div>
                        {days.map(({ label, date }) => {
                            const sessions = (week?.sessions ?? []).filter(session =>
                                session.date === date && session.shift === shift.id
                            )

                            return (
                                <div
                                    key={label}
                                    role={sessions.length > 1 ? 'group' : undefined}
                                    aria-label={sessions.length > 1 ? `${label}, ${shift.label}` : undefined}
                                    tabIndex={sessions.length > 1 ? 0 : undefined}
                                    data-today={date === today || undefined}
                                    className={`${styles.slot} ${sessions.length ? 'flex min-h-0 min-w-0 flex-col gap-1.5 overflow-y-auto overscroll-y-contain p-0.5 [contain:size]' : ''}`}
                                >
                                    {sessions.map(session => (
                                        <StudentWeeklySessionCard key={session.id} session={session} />
                                    ))}
                                </div>
                            )
                        })}
                    </Fragment>
                ))}
            </div>
        </section>
    )
}
