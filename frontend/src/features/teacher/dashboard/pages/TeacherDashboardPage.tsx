'use client'

import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
    ArrowRight, Bell, CalendarDays, ChartNoAxesColumnIncreasing, ChartPie, ChevronDown,
    ChevronRight, ClipboardCheck, GraduationCap, SquareCheck, TriangleAlert, Users,
    type LucideIcon,
} from 'lucide-react'
import dashboardBanner from '../assets/dashboard-banner.webp'
import { formatCenterDate, parseCenterDateTime } from '../../../../lib/date'
import type { TeacherSession } from '../../schedule/types/teacherScheduleTypes'
import { dashboardPreviewSessions } from '../../schedule/weekly/mock/teacherWeeklyPreview'
import { getTeacherWeeklySchedule } from '../../schedule/weekly/services/teacherWeeklyScheduleService'
import { getWeeklyAttendanceTotals, type WeeklyAttendanceClass } from '../services/teacherDashboardAttendanceService'
import {
    attendanceByClass, studentsToWatch, teacherMetrics, teacherTasks,
} from '../mock/teacherDashboardMock'
import styles from './TeacherDashboardPage.module.css'

const metricIcons = { violet: Users, sky: CalendarDays, amber: TriangleAlert, green: ChartPie }
const sessionStatusLabels = { ended: 'Đã kết thúc', ongoing: 'Đang diễn ra', upcoming: 'Sắp tới' }
const sessionTones = { morning: 'sky', afternoon: 'amber', evening: 'violet' }

function DashboardPanel({ id, title, icon: Icon, action, children }: {
    id: string
    title: string
    icon: LucideIcon
    action?: ReactNode
    children: ReactNode
}) {
    return (
        <section id={id} aria-labelledby={`${id}-title`} className={`${styles.panel} scroll-mt-4`}>
            <div className={styles.panelHead}>
                <h2 id={`${id}-title`} className="flex min-w-0 items-center gap-2.5 font-extrabold">
                    <Icon aria-hidden="true" className="size-[1em] shrink-0 text-[#1665ad]" strokeWidth={1.8} />
                    {title}
                </h2>
                {action}
            </div>
            {children}
        </section>
    )
}

export function TeacherDashboardPage({ preview }: { preview: boolean }) {
    const [attendanceClass, setAttendanceClass] = useState('all')
    const [weeklyAttendance, setWeeklyAttendance] = useState<WeeklyAttendanceClass[] | 'failed'>()
    const [now, setNow] = useState(Date.now)
    const today = formatCenterDate(new Date(now))
    const [todaySessions, setTodaySessions] = useState<TeacherSession[] | 'failed'>()
    const latestEnd = Array.isArray(todaySessions)
        ? todaySessions.reduce((latest, session) => {
            const end = parseCenterDateTime(session.endsAt)
            return end <= now ? Math.max(latest, end) : latest
        }, 0) : 0

    useEffect(() => {
        if (preview) return
        const refreshClock = () => setNow(Date.now())
        const timer = window.setInterval(refreshClock, 1_000)
        window.addEventListener('focus', refreshClock)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener('focus', refreshClock)
        }
    }, [preview])

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        getTeacherWeeklySchedule(today, controller.signal)
            .then(week => {
                if (!controller.signal.aborted) setTodaySessions(week.sessions.filter(session => session.date === today))
            })
            .catch(() => {
                if (!controller.signal.aborted) setTodaySessions('failed')
            })
        return () => controller.abort()
    }, [preview, today])

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        async function loadAttendance() {
            if (document.hidden) return
            try {
                const counts = await getWeeklyAttendanceTotals(controller.signal)
                if (!controller.signal.aborted) setWeeklyAttendance(counts)
            } catch {
                if (!controller.signal.aborted) setWeeklyAttendance('failed')
            }
        }
        void loadAttendance()
        const timer = window.setInterval(loadAttendance, 30_000)
        window.addEventListener('focus', loadAttendance)
        document.addEventListener('visibilitychange', loadAttendance)
        return () => {
            controller.abort()
            window.clearInterval(timer)
            window.removeEventListener('focus', loadAttendance)
            document.removeEventListener('visibilitychange', loadAttendance)
        }
    }, [preview, today, latestEnd])

    const sessions = preview ? dashboardPreviewSessions : Array.isArray(todaySessions) ? todaySessions.map(session => ({
        ...session,
        status: now < parseCenterDateTime(session.startsAt) ? 'upcoming' as const
            : now < parseCenterDateTime(session.endsAt) ? 'ongoing' as const : 'ended' as const,
    })) : undefined
    const scheduleHref = preview ? '/teacher-schedule' : '/teacher-schedule?live=1'
    const attendanceClasses = preview
        ? Object.keys(attendanceByClass).filter(id => id !== 'all').map(id => ({ id, name: `Toán ${id}` }))
        : Array.isArray(weeklyAttendance) ? weeklyAttendance.map(row => ({ id: String(row.class_id), name: row.class_name })) : []
    const selectedClass = attendanceClasses.some(row => row.id === attendanceClass) ? attendanceClass : 'all'
    const attendance = preview ? attendanceByClass[selectedClass as keyof typeof attendanceByClass]
        : Array.isArray(weeklyAttendance) ? weeklyAttendance
            .filter(row => selectedClass === 'all' || String(row.class_id) === selectedClass)
            .reduce((sum, row) => ({ present: sum.present + row.present, absent: sum.absent + row.absent, excused: 0 }),
                { present: 0, absent: 0, excused: 0 }) : weeklyAttendance
    const recorded = attendance && attendance !== 'failed' ? attendance : undefined
    const total = recorded ? recorded.present + recorded.excused + recorded.absent : 0
    const rate = recorded && total ? Math.round(100 * recorded.present / total) : 0
    const attendanceRows = [
        { label: 'Có mặt:', value: recorded?.present ?? 0, color: '#32ab77' },
        { label: 'Vắng:', value: recorded?.absent ?? 0, color: '#fa5f76' },
    ]
    const linkStyle = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[.91rem] font-semibold tracking-[-.035em] text-[#135eaa] max-[480px]:text-xs'

    return (
        <main className={styles.dashboard}>
            <header className={styles.banner}>
                <span className={styles.bannerArt}>
                    <Image src={dashboardBanner} alt="" fill priority sizes="(max-width: 1023px) 60vw, 65vw" className="object-fill" />
                </span>
                <span className={styles.bannerIcon}>
                    <GraduationCap aria-hidden="true" className="size-[3.05rem] max-[752px]:size-9" strokeWidth={1.8} />
                </span>
                <div className="relative min-w-0">
                    <h1>Dashboard giáo viên</h1>
                    <p>Theo dõi lịch dạy, lớp học và công việc trong ngày</p>
                </div>
            </header>
            <div className={styles.grid}>
                <section aria-label="Tổng quan" className={styles.metrics}>
                    {teacherMetrics.map(metric => {
                        const Icon = metricIcons[metric.tone]
                        const value = metric.key === 'sessions' ? sessions?.length ?? '—' : metric.value
                        return (
                            <div key={metric.key} className={`${styles.panel} ${styles.metric}`} data-tone={metric.tone}>
                                <span className={styles.metricIcon}>
                                    <Icon aria-hidden="true" className="size-[55%]" strokeWidth={1.8} />
                                </span>
                                <div className="min-w-0">
                                    <p>{metric.label}</p>
                                    <strong>{value}</strong>
                                </div>
                                <ChevronRight size={13} aria-hidden="true" className="ml-auto shrink-0 text-[#263e65] max-[570px]:hidden" />
                            </div>
                        )
                    })}
                </section>

                <div className={styles.column}>
                    <DashboardPanel id="lich-day-hom-nay" title="Lịch dạy hôm nay" icon={CalendarDays} action={
                        <Link href={scheduleHref} className={`${linkStyle} rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-4`}>
                            Xem lịch học <ChevronRight size={13} aria-hidden="true" />
                        </Link>
                    }>
                        {sessions?.length ? <ul className="border-t border-[#e2eaf7]">
                            {sessions.map(session => (
                                <li key={session.id} className={styles.sessionRow}>
                                    <Link
                                        href={{ pathname: '/teacher-schedule', query: { session: session.id, date: session.date, ...(preview ? {} : { live: '1' }) } }}
                                        data-tone={sessionTones[session.shift]}
                                        className={styles.session}
                                    >
                                        <span className={styles.sessionTime}>{session.timeRange}</span>
                                        <strong className="min-w-0 text-[.89rem] leading-tight font-extrabold tracking-[-.065em]">{session.className}</strong>
                                        <span className={styles.sessionStatus} data-status={session.status}>
                                            {sessionStatusLabels[session.status]}
                                        </span>
                                    </Link>
                                    {session.status === 'ongoing' && (
                                        <Link
                                            href={{ pathname: '/teacher-classes', query: { attendance: session.id, ...(preview ? { preview: '1' } : {}) } }}
                                            aria-label={`Điểm danh ${session.className}, ${session.timeRange}`}
                                            className={styles.attendanceLink}
                                        >
                                            <ClipboardCheck size={14} aria-hidden="true" />Điểm danh
                                        </Link>
                                    )}
                                </li>
                            ))}
                        </ul> : <p role="status" className="border-t border-[#e2eaf7] py-8 text-center text-sm text-[#536b8d]">
                            {todaySessions === 'failed' ? 'Không tải được lịch dạy hôm nay.' : sessions ? 'Hôm nay chưa có lịch dạy.' : 'Đang tải lịch dạy…'}
                        </p>}
                    </DashboardPanel>

                    <DashboardPanel id="viec-can-lam" title="Việc cần làm" icon={SquareCheck} action={
                        <button type="button" disabled className={linkStyle}>Xem tất cả <ChevronRight size={13} aria-hidden="true" /></button>
                    }>
                        <div className={`${styles.tasks} divide-y divide-[#e8edf8] border-t border-[#e8edf8]`}>
                            {teacherTasks.map(task => (
                                <label key={task.id} className={styles.task}>
                                    <span aria-hidden="true" className="h-[77%] w-1 rounded-full" style={{ backgroundColor: task.color }} />
                                    <input type="checkbox" className="peer size-[14px] accent-[#2068b2]" />
                                    <span className="text-[.89rem] leading-tight font-extrabold tracking-[-.05em] peer-checked:text-[#536b8d] peer-checked:line-through">{task.title}</span>
                                    {task.badge && <span className={`${styles.alertBadge} whitespace-nowrap`}>{task.badge}</span>}
                                </label>
                            ))}
                        </div>
                    </DashboardPanel>
                </div>

                <div className={styles.column}>
                    <DashboardPanel id="chuyen-can-tuan-nay" title="Chuyên cần tuần này" icon={ChartNoAxesColumnIncreasing} action={
                        <label className="relative inline-flex shrink-0 items-center">
                            <span className="sr-only">Lọc chuyên cần theo lớp</span>
                            <select value={selectedClass} onChange={event => setAttendanceClass(event.target.value)} className="max-w-36 cursor-pointer appearance-none pr-5 text-[.93rem] font-semibold text-[#183556]">
                                <option value="all">Tất cả lớp</option>
                                {attendanceClasses.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
                            </select>
                            <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-0" />
                        </label>
                    }>
                        {!attendance ? <p role="status">Đang tải chuyên cần…</p>
                            : attendance === 'failed' ? <p role="status">Không tải được chuyên cần.</p>
                            : !total ? <p>Tuần này chưa có kết quả điểm danh.</p> : <div className={styles.attendance} aria-live="polite">
                            <div className={styles.dial} style={{ '--dial-fill': `${rate * .695}%` } as CSSProperties}>
                                <strong>{rate}%</strong><span>Chuyên cần</span>
                            </div>
                            <ul className="grid min-w-0 gap-1.5 text-[.87rem] font-semibold tracking-[-.04em]">
                                {attendanceRows.map(row => (
                                    <li key={row.label} className="flex items-center justify-between gap-1.5 whitespace-nowrap">
                                        <span className="flex items-center gap-2"><span aria-hidden="true" className="size-[9px] shrink-0 rounded-full" style={{ backgroundColor: row.color }} />{row.label}</span>
                                        <strong>{row.value}/{total}</strong>
                                    </li>
                                ))}
                            </ul>
                        </div>}
                    </DashboardPanel>

                    <DashboardPanel id="hoc-sinh-can-chu-y" title="Học sinh cần chú ý" icon={Users} action={
                        <button type="button" disabled className={linkStyle}>Xem chi tiết <ArrowRight size={13} aria-hidden="true" /></button>
                    }>
                        <ul className="border-t border-[#e2eaf7]">
                            {studentsToWatch.map(student => (
                                <li key={student.name} className={styles.student}>
                                    <span aria-hidden="true" className={styles.studentAvatar}>
                                        {student.name.split(' ').at(-1)?.[0]}
                                    </span>
                                    <div className={styles.studentName}>
                                        <strong>{student.name}</strong><p>{student.group}</p>
                                    </div>
                                    <span className={`${styles.alertBadge} ${styles.studentReason}`}>{student.reason}</span>
                                    <button type="button" disabled className={styles.reminder}>
                                        <Bell size={13} aria-hidden="true" />Nhắc nhở
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </DashboardPanel>
                </div>
            </div>
        </main>
    )
}
