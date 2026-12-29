import { StudentNewLabel, StudentNoticeSummary, studentHighlight } from '../../../../components/layout/student/StudentPhoneNotices'
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { StudentPhoneBadge, StudentPhoneMessage, StudentPhoneSection, StudentPhoneSession, phoneCard, phoneScreen } from '../../../../components/layout/student/StudentPhoneParts'
import { StudentPhoneTitle } from '../../../../components/layout/student/StudentPhoneTitle'
import { addCalendarDays, formatDayMonth, formatLocalTimeRange, formatWeekdayDate, weekdayIndex } from '../../../../lib/date'
import type { UpcomingSession } from '../upcoming/services/upcomingScheduleService'
import { WEEK_DAYS } from '../weekly/components/StudentWeeklyGrid'
import { getWeeklyScheduleResponse } from '../weekly/services/weeklyScheduleService'
import type { WeeklySchedule } from '../weekly/types/weeklyScheduleTypes'

type Props = {
    week: WeeklySchedule | null
    today: string
    selectedDate: string
    loadError?: string
    upcoming: UpcomingSession | null | undefined
    upcomingError: boolean
    onWeekChange: (days: number) => void
    transferButton: ReactNode
}

function weekLabel(monday: string) {
    const sunday = addCalendarDays(monday, 6)
    const sameMonth = monday.slice(0, 7) === sunday.slice(0, 7)
    return `${sameMonth ? Number(monday.slice(8)) : formatDayMonth(monday)} – ${formatDayMonth(sunday)}`
}

function StudentSessionCard({ muted, ...session }: ComponentProps<typeof StudentPhoneSession> & { muted?: boolean }) {
    return (
        <li data-muted={muted || undefined} className={phoneCard + ' group flex items-center gap-[13px] px-4 py-3.5 data-muted:bg-[#f7fafd]' + studentHighlight}>
            <StudentPhoneSession {...session} />
        </li>
    )
}

type NextSession = Pick<UpcomingSession, 'class_name' | 'topic' | 'starts_at' | 'ends_at'>

/** Hôm nay có buổi thì tìm thêm buổi sau đó, trong tuần này và tuần tới. */
function useLaterSession(upcoming: Props['upcoming'], today: string) {
    const [later, setLater] = useState<NextSession>()
    const start = upcoming?.starts_at
    useEffect(() => {
        if (start?.slice(0, 10) !== today) return
        const controller = new AbortController()
        getWeeklyScheduleResponse(today, controller.signal, 2).then(({ sessions, my_session_ids: mine, transferred_session_ids: moved }) => {
            if (controller.signal.aborted) return
            setLater(sessions.filter(session => mine.includes(session.id) && !moved.includes(session.id) && session.starts_at > start)
                .toSorted((first, second) => first.starts_at.localeCompare(second.starts_at))[0])
        }, () => { if (!controller.signal.aborted) setLater(undefined) })
        return () => controller.abort()
    }, [start, today])
    return later
}

export function StudentPhoneSchedule({ week, today, selectedDate, loadError, upcoming, upcomingError, onWeekChange, transferButton }: Props) {
    // Đổi tuần thì giữ nguyên thứ đang xem. Chọn ngày trong tuần không cần tải lại lịch.
    const [weekday, setWeekday] = useState(() => weekdayIndex(selectedDate))
    const monday = addCalendarDays(selectedDate, -weekdayIndex(selectedDate))
    const day = addCalendarDays(monday, weekday)
    const sessions = week?.sessions ?? []
    const daySessions = sessions.filter(session => session.date === day)
        .toSorted((first, second) => (first.time ?? '').localeCompare(second.time ?? ''))
    const own = daySessions.filter(session => session.status)
    // Ca gốc đã có dòng “Đã chuyển ca” ngay trên danh sách gợi ý.
    const displayed = new Set(own.map(session => session.id))
    const sameLesson = own.flatMap(session => session.sameLesson ?? []).filter(session => !displayed.has(session.id))
    const others = Array.from(new Map(sameLesson.map(session => [session.id, session])).values())
        .sort((first, second) => first.starts_at.localeCompare(second.starts_at))
    const later = useLaterSession(upcoming, today)
    const next = upcoming?.starts_at.slice(0, 10) === today ? later : upcoming
    const nextDate = next?.starts_at.slice(0, 10)

    function sessionCard(session: (typeof sessions)[number]) {
        const [start, end] = (session.time ?? '').split('–')
        return <StudentSessionCard key={session.id} start={start} end={end} title={session.topic} muted={session.status !== 'mine'}
            note={[session.label, session.className].filter(Boolean).join(' · ')}
            badge={session.status === 'mine' ? <><StudentPhoneBadge tone="blue">Lớp của em</StudentPhoneBadge> <StudentNewLabel matches={item => item.href === `/student-schedule?date=${day}`} /></>
                : session.status === 'transferred' ? <StudentPhoneBadge tone="gray">Đã chuyển ca</StudentPhoneBadge> : undefined} />
    }

    return (
        <div className={phoneScreen}>
            <StudentPhoneTitle title="Lịch học" note={`Tháng ${Number(day.slice(5, 7))}/${day.slice(0, 4)}`} />
            <section className={phoneCard + ' p-3'} aria-label="Chọn ngày">
                <div className="flex items-center justify-between pb-2">
                    <button type="button" className="grid size-11 place-items-center rounded-full active:bg-[#edf3fb]" aria-label="Tuần trước" onClick={() => onWeekChange(-7)}><ChevronLeft size={20} aria-hidden="true" /></button>
                    <b className="text-[15px]" aria-live="polite">{weekLabel(monday)}</b>
                    <button type="button" className="grid size-11 place-items-center rounded-full active:bg-[#edf3fb]" aria-label="Tuần sau" onClick={() => onWeekChange(7)}><ChevronRight size={20} aria-hidden="true" /></button>
                </div>
                <div className="grid grid-cols-7 gap-[3px]">
                    {WEEK_DAYS.map((label, index) => {
                        const date = addCalendarDays(monday, index)
                        const hasClass = sessions.some(session => session.date === date && session.status === 'mine')
                        return (
                            <button key={label} type="button" aria-pressed={weekday === index} aria-current={date === today ? 'date' : undefined}
                                aria-label={formatWeekdayDate(date) + (hasClass ? ', có buổi học của em' : '')} onClick={() => setWeekday(index)}
                                className="group flex flex-col items-center gap-[3px] rounded-[14px] py-[9px] aria-[current=date]:text-[#1a5fb4] aria-pressed:bg-[#1b4f94]! aria-pressed:text-white!">
                                <span className="text-[12.5px] leading-[1.3] text-[#566d89] group-aria-pressed:text-[#dbe9fc]">{label}</span>
                                <b className="text-[17px] leading-[1.3] tabular-nums">{Number(date.slice(8))}</b>
                                <i className={'size-1.5 rounded-full ' + (hasClass ? 'bg-[#2573d3] group-aria-pressed:bg-white' : '')} aria-hidden="true" />
                            </button>
                        )
                    })}
                </div>
            </section>

            <StudentPhoneSection title={formatWeekdayDate(day)}>
                {loadError && <div className="mb-[9px]"><StudentPhoneMessage alert>{loadError}</StudentPhoneMessage></div>}
                {week && !loadError && <StudentNoticeSummary matches={item =>
                    (item.href === '/student-schedule' && day === today) || (item.href === `/student-schedule?date=${day}` && !own.some(session => session.status === 'mine'))
                } />}
                {own.length ? <ul className="grid gap-[9px]">{own.map(sessionCard)}</ul>
                    : !loadError && <StudentPhoneMessage>{!week ? 'Đang tải lịch…' : day === today ? 'Hôm nay em không có buổi học.' : 'Ngày này em không có buổi học.'}</StudentPhoneMessage>}
                <div className="mt-[9px]">{transferButton}</div>
            </StudentPhoneSection>

            {others.length > 0 && <StudentPhoneSection title="Buổi cùng kiến thức">
                <ul className="grid gap-[9px]">{others.map(session => {
                    const date = session.starts_at.slice(0, 10)
                    const year = date.slice(0, 4)
                    const dateLabel = `${WEEK_DAYS[weekdayIndex(date)]}, ${formatDayMonth(date)}${year === day.slice(0, 4) ? '' : `/${year}`}`
                    return <StudentSessionCard key={session.id} muted start={session.starts_at.slice(11, 16)} end={session.ends_at.slice(11, 16)}
                        title={session.topic.trim() || 'Buổi học'} note={`Buổi ${session.teaching_week} · ${session.class_name} · ${dateLabel}`} />
                })}</ul>
            </StudentPhoneSection>}

            {nextDate !== day && (next || !upcoming) && <StudentPhoneSection title="Buổi tiếp theo">
                {next && nextDate ? <ul>
                    <StudentSessionCard start={WEEK_DAYS[weekdayIndex(nextDate)]} end={formatDayMonth(nextDate)} title={next.topic.trim() || 'Buổi học'}
                        note={[formatLocalTimeRange(next.starts_at, next.ends_at), next.class_name].filter(Boolean).join(' · ')} />
                </ul> : <StudentPhoneMessage>{upcomingError ? 'Không tải được buổi học tiếp theo.' : upcoming === undefined ? 'Đang tải lịch…' : 'Chưa có buổi học tiếp theo.'}</StudentPhoneMessage>}
            </StudentPhoneSection>}
        </div>
    )
}
