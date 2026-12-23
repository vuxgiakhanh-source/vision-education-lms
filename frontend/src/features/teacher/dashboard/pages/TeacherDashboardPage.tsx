'use client'

import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { AssistantMonth } from '../components/AssistantMonth'
import { useTeacherScheduleData } from '../../schedule/services/useTeacherScheduleData'
import { teacherClassLabel } from '../../sessions/services/teacherSessionService'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
    ArrowRight, Bell, FolderPlus, Wallet, CalendarDays, ChartNoAxesColumnIncreasing, ChartPie, ChevronDown,
    ChevronRight, ClipboardCheck, GraduationCap, SquareCheck, TriangleAlert, Users,
    type LucideIcon,
} from 'lucide-react'
import dashboardBanner from '../assets/dashboard-banner.webp'
import { formatCenterDate, parseCenterDateTime } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { dashboardPreviewSessions } from '../../schedule/weekly/mock/teacherWeeklyPreview'
import { isAxiosError } from 'axios'
import { remindStudent, loadAttendance, loadAttention, loadTasks, loadTodaySessions, type WeeklyAttendanceClass } from '../services/teacherDashboardService'
import {
    attendanceByClass, studentsToWatch, previewClassCount, teacherTasks,
} from '../mock/teacherDashboardMock'
import styles from './TeacherDashboardPage.module.css'

const metricIcons = { violet: Users, sky: CalendarDays, amber: TriangleAlert, green: ChartPie }
const sessionStatusLabels = { ended: 'Đã kết thúc', ongoing: 'Đang diễn ra', upcoming: 'Sắp tới' }
const sessionTones = { morning: 'sky', afternoon: 'amber', evening: 'violet' }

type AttendanceCounts = { present: number; absent: number; excused: number }

function sumAttendance(rows: WeeklyAttendanceClass[]): AttendanceCounts {
    return rows.reduce((sum, row) => ({
        present: sum.present + row.present,
        absent: sum.absent + row.absent,
        excused: 0,
    }), { present: 0, absent: 0, excused: 0 })
}

function attendanceCount(counts: AttendanceCounts) {
    return counts.present + counts.absent + counts.excused
}

function attendanceRate(counts?: AttendanceCounts) {
    const total = counts && attendanceCount(counts)
    return counts && total ? Math.round(100 * counts.present / total) : null
}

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
    const profile = useAuthProfile()
    const assistant = profile?.role === 'teaching_assistant'
    const skipTasks = preview || profile?.role !== 'teacher'
    const [attendanceClass, setAttendanceClass] = useState('all')
    const [now, setNow] = useState(Date.now)
    const today = formatCenterDate(new Date(now))
    const schedule = useTeacherScheduleData(preview, today, loadTodaySessions)
    const todaySessions = schedule.data
    const latestEnd = Array.isArray(todaySessions)
        ? todaySessions.reduce((latest, session) => {
            const end = parseCenterDateTime(session.endsAt)
            return end <= now ? Math.max(latest, end) : latest
        }, 0) : 0
    const reportRevision = useLiveRevision(!preview, 'reports')
    const taskRevision = useLiveRevision(!skipTasks, 'materials', 'finance', 'reports')
    const tasks = useTeacherScheduleData(skipTasks, today, loadTasks, taskRevision)
    const attendance = useTeacherScheduleData(preview, today, loadAttendance, `${latestEnd}:${reportRevision}`)
    const weeklyAttendance = attendance.data
    const attention = useTeacherScheduleData(preview, today, loadAttention, `${latestEnd}:${reportRevision}`)
    const [expanded, setExpanded] = useState(false)
    const [sending, setSending] = useState<number>()
    const [feedback, setFeedback] = useState('')
    async function remind(id: number, version: string, name: string) {
        if (sending !== undefined) return
        setSending(id)
        setFeedback('')
        try {
            await remindStudent(id, version)
            setFeedback(`Đã nhắc ${name}.`)
        } catch (error) {
            setFeedback(isAxiosError(error) && error.response?.status === 409
                ? 'Cảnh báo đã thay đổi hoặc tài khoản không còn hoạt động.'
                : 'Chưa xác nhận được lời nhắc. Vui lòng thử lại.')
        } finally {
            setSending(undefined)
            attention.retry()
        }
    }
    const watched = preview ? studentsToWatch.map(student => ({ ...student, id: student.name, reminded: false, version: '' }))
        : attention.data?.students.slice(0, expanded ? undefined : 5).map(student => ({
            ...student,
            reason: [
                student.absence_warning && 'Vắng 2 buổi liên tiếp',
                student.score_warning && '2 bài liên tiếp dưới 7',
            ].filter(Boolean).join(' · '),
        }))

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

    const sessions = preview ? dashboardPreviewSessions : Array.isArray(todaySessions) ? todaySessions.map(session => ({
        ...session,
        className: teacherClassLabel(session.className, session.grade),
        status: now < parseCenterDateTime(session.startsAt) ? 'upcoming' as const
            : now < parseCenterDateTime(session.endsAt) ? 'ongoing' as const : 'ended' as const,
    })) : undefined
    const scheduleHref = preview ? '/teacher-schedule?preview=1' : '/teacher-schedule'
    const attendanceClasses = preview
        ? Object.keys(attendanceByClass).filter(id => id !== 'all').map(id => ({ id, name: `Toán ${id}` }))
        : Array.isArray(weeklyAttendance) ? weeklyAttendance.map(row => ({ id: String(row.class_id), name: teacherClassLabel(row.class_name, row.grade) })) : []
    const selectedClass = attendanceClasses.some(row => row.id === attendanceClass) ? attendanceClass : 'all'
    const overall = preview ? attendanceByClass.all
        : Array.isArray(weeklyAttendance) ? sumAttendance(weeklyAttendance) : undefined
    const recorded = selectedClass === 'all' ? overall
        : preview ? attendanceByClass[selectedClass as keyof typeof attendanceByClass]
        : Array.isArray(weeklyAttendance) ? sumAttendance(weeklyAttendance.filter(row => String(row.class_id) === selectedClass))
        : undefined
    const total = recorded ? attendanceCount(recorded) : 0
    const rate = attendanceRate(recorded)
    const overallRate = attendanceRate(overall)
    const teacherMetrics = [
        { key: 'classes', label: assistant ? 'Lớp phụ trách' : 'Lớp đang quản lý', value: preview ? previewClassCount : Array.isArray(weeklyAttendance) ? weeklyAttendance.filter(row => row.active).length : '—', tone: 'violet' },
        { key: 'sessions', label: 'Buổi dạy hôm nay', value: sessions?.length ?? '—', tone: 'sky' },
        { key: 'students', label: assistant ? 'HS cần chú ý' : 'Học sinh cần chú ý', value: preview ? studentsToWatch.length : attention.data?.total ?? '—', tone: 'amber' },
        { key: 'attendance', label: 'Chuyên cần tuần này', value: overallRate === null ? '—' : `${overallRate}%`, tone: 'green' },
    ] as const
    const attendanceRows = [
        { label: 'Có mặt:', value: recorded?.present ?? 0, color: '#32ab77' },
        { label: 'Vắng:', value: recorded?.absent ?? 0, color: '#fa5f76' },
    ]
    const linkStyle = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[.91rem] font-semibold tracking-[-.035em] text-[#135eaa] max-[480px]:text-xs'
    const scheduleLinkStyle = assistant ? `${linkStyle} min-h-[44px] px-2 -mx-2` : linkStyle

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
                    <h1>{assistant ? 'Tổng quan' : 'Dashboard giáo viên'}</h1>
                    {process.env.NODE_ENV === 'development' ? (
                        <p>
                            {preview && 'Đang xem dữ liệu mẫu · '}
                            <Link
                                href={preview ? '/teacher-dashboard' : '/teacher-dashboard?preview=1'}
                                className="font-semibold underline underline-offset-4"
                                prefetch={false}
                            >
                                {preview ? 'Xem dữ liệu thật' : 'Xem dữ liệu mẫu'}
                            </Link>
                        </p>
                    ) : <p>{assistant ? 'Theo dõi lịch trực, lớp phụ trách và chấm công' : 'Theo dõi lịch dạy, lớp học và công việc trong ngày'}</p>}
                </div>
            </header>
            {(schedule.failed || attendance.failed) && <p role="status" className="text-sm text-amber-900">
                Chưa cập nhật được {[schedule.failed && 'lịch dạy', attendance.failed && 'chuyên cần'].filter(Boolean).join(' và ')}.
                {' '}Dữ liệu hiển thị có thể đã cũ.{' '}
                <button type="button" className="font-semibold underline" onClick={() => {
                    if (schedule.failed) schedule.retry()
                    if (attendance.failed) attendance.retry()
                }}>Thử lại</button>
            </p>}
            <div className={styles.grid}>
                <section aria-label="Tổng quan" className={styles.metrics}>
                    {teacherMetrics.map(metric => {
                        const Icon = metricIcons[metric.tone]
                        return (
                            <div key={metric.key} className={`${styles.panel} ${styles.metric}`} data-tone={metric.tone}>
                                <span className={styles.metricIcon}>
                                    <Icon aria-hidden="true" className="size-[55%]" strokeWidth={1.8} />
                                </span>
                                <div className="min-w-0">
                                    <p>{metric.label}</p>
                                    <strong>{metric.value}</strong>
                                </div>
                            </div>
                        )
                    })}
                </section>

                <div className={styles.column}>
                    <DashboardPanel id="lich-day-hom-nay" title="Lịch dạy hôm nay" icon={CalendarDays} action={
                        <Link href={scheduleHref} className={`${scheduleLinkStyle} rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-4`}>
                            Xem lịch học <ChevronRight size={13} aria-hidden="true" />
                        </Link>
                    }>
                        {sessions?.length ? <ul className="border-t border-[#e2eaf7]">
                            {sessions.map(session => (
                                <li key={session.id} className={styles.sessionRow}>
                                    <Link
                                        href={{ pathname: '/teacher-schedule', query: { session: session.id, date: session.date, ...(preview ? { preview: '1' } : {}) } }}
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
                            {schedule.failed && !todaySessions ? 'Không tải được lịch dạy hôm nay.' : sessions ? 'Hôm nay chưa có lịch dạy.' : 'Đang tải lịch dạy…'}
                        </p>}
                    </DashboardPanel>

                    {assistant ? <DashboardPanel id="cham-cong" title="Chấm công tháng này" icon={ClipboardCheck}
                        action={<Link className={scheduleLinkStyle} href="/teacher-schedule">Lịch làm việc <ArrowRight size={15} /></Link>}>
                        <AssistantMonth today={today} now={now} />
                    </DashboardPanel> : <DashboardPanel id="viec-can-lam" title="Việc cần làm" icon={SquareCheck} action={preview && (
                        <button type="button" disabled className={linkStyle}>Xem tất cả <ChevronRight size={13} aria-hidden="true" /></button>
                    )}>
                        {preview ? <div className={styles.tasks}>
                            {teacherTasks.map(task => (
                                <label key={task.id} className={styles.task}
                                    style={{ borderInlineStartColor: task.color }}>
                                    <input type="checkbox" className="peer size-[14px] accent-[#2068b2]" />
                                    <span className="text-[.89rem] leading-snug font-semibold peer-checked:text-[#536b8d] peer-checked:line-through">{task.title}</span>
                                    {task.badge && <span className={`${styles.alertBadge} whitespace-nowrap`}>{task.badge}</span>}
                                </label>
                            ))}
                        </div> : <div className={styles.tasks} aria-live="polite">
                            {tasks.failed ? <p role="alert">Chưa cập nhật được công việc.{' '}
                                <button type="button" className={linkStyle} onClick={tasks.retry}>Thử lại</button>
                            </p> : !tasks.data ? <p>Đang tải công việc…</p>
                                : !tasks.data.materials.length && !tasks.data.unpaid &&
                                    <p className="py-8 text-center text-sm text-[#536b8d]">Không có việc cần làm.</p>}
                            {tasks.data?.materials.map(task => (
                                <Link key={task.session_id} href={`/teacher-schedule?session=${task.session_id}&date=${task.date}#tai-lieu-buoi-hoc`}
                                    className={styles.task} style={{ borderInlineStartColor: '#1665ad' }}>
                                    <FolderPlus size={18} aria-hidden="true" />
                                    <span className="text-sm font-semibold">Thêm tài liệu · Khối {task.grade} · Tuần {task.week}</span>
                                    <ChevronRight size={16} aria-hidden="true" />
                                </Link>
                            ))}
                            {tasks.data && tasks.data.unpaid !== null && tasks.data.unpaid > 0 && (
                                <Link href={`/teacher-finance?unpaid=${tasks.data.period}`}
                                    className={styles.task} style={{ borderInlineStartColor: '#d97706' }}>
                                    <Wallet size={18} aria-hidden="true" />
                                    <span className="text-sm font-semibold">Chưa đóng đủ học phí tháng {tasks.data.period.split('-').reverse().join('/')}</span>
                                    <span className={styles.alertBadge}>{tasks.data.unpaid} em</span>
                                </Link>
                            )}
                        </div>}
                    </DashboardPanel>}
                </div>

                <div className={styles.column}>
                    <DashboardPanel id="chuyen-can-tuan-nay" title="Chuyên cần tuần này" icon={ChartNoAxesColumnIncreasing} action={
                        <label className="relative inline-flex shrink-0 items-center">
                            <span className="sr-only">Lọc chuyên cần theo lớp</span>
                            <select value={selectedClass} onChange={event => setAttendanceClass(event.target.value)}
                                title={attendanceClasses.find(row => row.id === selectedClass)?.name ?? 'Tất cả lớp'}
                                className="max-w-36 truncate cursor-pointer appearance-none pr-5 text-[.93rem] font-semibold text-[#183556]">
                                <option value="all">Tất cả lớp</option>
                                {attendanceClasses.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
                            </select>
                            <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-0" />
                        </label>
                    }>
                        {!preview && attendance.failed && <p role="alert">
                            {weeklyAttendance ? 'Chưa cập nhật được chuyên cần. Đang hiển thị số liệu lần trước.' : 'Không tải được chuyên cần.'}{' '}
                            <button type="button" className="underline" onClick={attendance.retry}>Thử lại</button>
                        </p>}
                        {!preview && weeklyAttendance === undefined ? (!attendance.failed && <p role="status">Đang tải chuyên cần…</p>)
                            : rate === null ? <p>Tuần này chưa có kết quả điểm danh.</p> : <div className={styles.attendance} aria-live="polite">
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

                    <DashboardPanel id="hoc-sinh-can-chu-y" title="Học sinh cần chú ý" icon={Users} action={preview ? (
                        <button type="button" disabled className={linkStyle}>Xem chi tiết <ArrowRight size={13} aria-hidden="true" /></button>
                    ) : (
                        <Link href="/teacher-students?attention=1" className={linkStyle}>
                            Xem chi tiết <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                    )}>
                        {attention.failed && <p role="alert">
                            {watched ? 'Chưa cập nhật được cảnh báo. Đang hiển thị dữ liệu lần trước.' : 'Không tải được cảnh báo.'}{' '}
                            <button type="button" className={linkStyle} onClick={attention.retry}>Thử lại</button>
                        </p>}
                        {watched?.length ? <ul className="border-t border-[#e2eaf7]" aria-live="polite">
                            {watched.map(student => (
                                <li key={student.id} className={styles.student}>
                                    <span aria-hidden="true" className={styles.studentAvatar}>
                                        {student.name.split(' ').at(-1)?.[0]}
                                    </span>
                                    <div className={styles.studentName}>
                                        <strong>{student.name}</strong><p>{student.group}{!preview && ` · HS${student.id}`}</p>
                                    </div>
                                    <span className={`${styles.alertBadge} ${styles.studentReason}`}>{student.reason}</span>
                                    <button type="button" className={styles.reminder}
                                        disabled={preview || attention.failed || student.reminded || sending !== undefined}
                                        onClick={() => typeof student.id === 'number' && remind(student.id, student.version, student.name)}>
                                        <Bell size={13} aria-hidden="true" />
                                        {student.reminded ? 'Đã nhắc' : sending === student.id ? 'Đang gửi…' : 'Nhắc nhở'}
                                    </button>
                                </li>
                            ))}
                        </ul> : !attention.failed && <p role="status" className="border-t border-[#e2eaf7] py-8 text-center text-sm text-[#536b8d]">
                            {watched ? 'Không có học sinh cần chú ý.' : 'Đang tải cảnh báo…'}
                        </p>}
                        {!preview && (attention.data?.total ?? 0) > 5 &&
                            <button type="button" className={linkStyle} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                                {expanded ? 'Thu gọn' : `Xem cả ${attention.data?.total} học sinh`}
                            </button>}
                        {feedback && <p role="status" className="text-sm">{feedback}</p>}
                    </DashboardPanel>
                </div>
            </div>
        </main>
    )
}
