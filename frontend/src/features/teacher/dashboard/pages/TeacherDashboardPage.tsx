'use client'

import { RetryButton } from '../../../../components/RetryButton'
import { useAuthProfile } from '../../../auth/guards/AuthGuard'
import { AssistantMonth } from '../components/AssistantMonth'
import { useTeacherScheduleData } from '../../schedule/services/useTeacherScheduleData'
import { teacherClassLabel } from '../../sessions/services/teacherSessionService'
import Image from 'next/image'
import Link from 'next/link'
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import {
    ArrowRight, Bell, FolderPlus, Wallet, CalendarDays, ChartNoAxesColumnIncreasing, ChartPie,
    ChevronRight, ClipboardCheck, GraduationCap, SquareCheck, TriangleAlert, Users,
    type LucideIcon,
} from 'lucide-react'
import dashboardBanner from '../assets/dashboard-banner.webp'
import { formatCenterDate, formatDayMonth, parseCenterDateTime } from '../../../../lib/date'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { isAxiosError } from 'axios'
import { remindStudent, loadAttendance, loadAttention, loadTasks, loadTodaySessions, type WeeklyAttendanceClass } from '../services/teacherDashboardService'

const panelBox = 'min-w-0 px-[calc(21*var(--unit))] border border-(--dashboard-card-line) rounded-(--dashboard-card-radius) [box-shadow:var(--dashboard-card-shadow)] max-[570.98px]:px-[calc(13*var(--unit))]'
const toneVars = {
    violet: '[--tone-ink:#7144b8] [--tone-bg:#efeaff] [--session-ink:#4535a4] [--session-bg:#ebe6ff] [--session-accent:#8358ed]',
    sky: '[--tone-ink:#1558c3] [--tone-bg:#e5efff] [--session-ink:#194679] [--session-bg:#ddecfc] [--session-accent:#2484df]',
    amber: '[--tone-ink:#b67700] [--tone-bg:#fff4dc] [--session-ink:#815300] [--session-bg:#fbefda] [--session-accent:#ffb337]',
    green: '[--tone-ink:#118457] [--tone-bg:#e3f7f0]',
}
// Hai danh sách cuối trang lăn trong khung, để khung không dài theo số việc hay số học sinh.
const listBox = 'relative max-h-[22rem] overflow-auto [scrollbar-width:thin] [scrollbar-color:#bbcce5_transparent] border-t border-[#e2eaf7] [&>li+li]:border-t [&>li+li]:border-[#e8eef8]'
const taskRow = 'grid min-h-[3.6rem] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-1 py-2 hover:bg-[#edf4fc] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1665ad]'
const taskIcon = 'grid size-9 place-items-center rounded-[.8rem]'
const taskAction = 'inline-flex items-center gap-1 whitespace-nowrap text-[.8rem] font-bold text-[#135eaa]'
// Hàng có nút Điểm danh xuống dòng ở màn hẹp và 981–1280px.
const ongoingRow = '[@media(max-width:480px),(981px<=width<=1280px)]:flex-wrap [@media(max-width:480px),(981px<=width<=1280px)]:gap-0 [@media(max-width:480px),(981px<=width<=1280px)]:pb-[.4rem]'
const ongoingSession = '[@media(max-width:480px),(981px<=width<=1280px)]:basis-full'

const metricIcons = { violet: Users, sky: CalendarDays, amber: TriangleAlert, green: ChartPie }
const sessionStatusLabels = { ended: 'Đã kết thúc', ongoing: 'Đang diễn ra', upcoming: 'Sắp tới' }
const sessionTones = { morning: 'sky', afternoon: 'amber', evening: 'violet' }

/** Buổi hôm nay và sắp tới đứng trước, gần nhất lên đầu; buổi đã dạy xếp sau. */
function orderTasks<Task extends { date: string }>(tasks: Task[], today: string) {
    const coming = tasks.filter(task => task.date >= today).sort((a, b) => a.date.localeCompare(b.date))
    const taught = tasks.filter(task => task.date < today).sort((a, b) => b.date.localeCompare(a.date))
    return [...coming, ...taught]
}

function taskDay(date: string, today: string) {
    const days = Math.round((Date.parse(date) - Date.parse(today)) / 86_400_000)
    if (days === 0) return 'Dạy hôm nay'
    if (days === 1) return 'Dạy ngày mai'
    return `${days < 0 ? 'Đã dạy' : 'Dạy'} ngày ${formatDayMonth(date)}`
}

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
        <section id={id} aria-labelledby={`${id}-title`} className={`${panelBox} [background:var(--dashboard-card-fill)] pb-[calc(11*var(--unit))] scroll-mt-4 [@media(width>980px)]:flex [@media(width>980px)]:flex-col`}>
            <div className="flex justify-between items-center gap-[calc(8*var(--unit))] min-h-[calc(54*var(--unit))] max-[570.98px]:flex-wrap max-[570.98px]:py-[.35rem]">
                <h2 id={`${id}-title`} className="flex min-w-0 items-center gap-2.5 font-extrabold text-[length:clamp(1rem,.785rem_+_.48vw,1.34rem)] leading-[1.25] tracking-[-.02em] max-[480.98px]:text-[1rem]">
                    <Icon aria-hidden="true" className="size-[1em] shrink-0 text-[#1665ad]" strokeWidth={1.8} />
                    {title}
                </h2>
                {action}
            </div>
            {children}
        </section>
    )
}

export function TeacherDashboardPage() {
    const profile = useAuthProfile()
    const assistant = profile?.role === 'teaching_assistant'
    const skipTasks = profile?.role !== 'teacher'
    const [attendanceClass, setAttendanceClass] = useState('all')
    const [now, setNow] = useState(Date.now)
    const today = formatCenterDate(new Date(now))
    const schedule = useTeacherScheduleData(false, today, loadTodaySessions)
    const todaySessions = schedule.data
    const latestEnd = Array.isArray(todaySessions)
        ? todaySessions.reduce((latest, session) => {
            const end = parseCenterDateTime(session.endsAt)
            return end <= now ? Math.max(latest, end) : latest
        }, 0) : 0
    const reportRevision = useLiveRevision(true, 'reports')
    const taskRevision = useLiveRevision(!skipTasks, 'materials', 'finance', 'reports')
    const tasks = useTeacherScheduleData(skipTasks, today, loadTasks, taskRevision)
    const attendance = useTeacherScheduleData(false, today, loadAttendance, `${latestEnd}:${reportRevision}`)
    const weeklyAttendance = attendance.data
    const attention = useTeacherScheduleData(false, today, loadAttention, `${latestEnd}:${reportRevision}`)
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
    const watched = attention.data?.students.map(student => ({
            ...student,
            reason: [
                student.absence_warning && 'Vắng 2 buổi liên tiếp',
                student.score_warning && '2 bài liên tiếp dưới 7',
            ].filter(Boolean).join(' · '),
        }))

    useEffect(() => {
        const refreshClock = () => setNow(Date.now())
        const timer = window.setInterval(refreshClock, 1_000)
        window.addEventListener('focus', refreshClock)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener('focus', refreshClock)
        }
    }, [])

    const sessions = Array.isArray(todaySessions) ? todaySessions.map(session => ({
        ...session,
        className: teacherClassLabel(session.className, session.grade),
        status: now < parseCenterDateTime(session.startsAt) ? 'upcoming' as const
            : now < parseCenterDateTime(session.endsAt) ? 'ongoing' as const : 'ended' as const,
    })) : undefined
    const attendanceClasses = Array.isArray(weeklyAttendance) ? weeklyAttendance.map(row => ({ id: String(row.class_id), name: teacherClassLabel(row.class_name, row.grade) })) : []
    const selectedClass = attendanceClasses.some(row => row.id === attendanceClass) ? attendanceClass : 'all'
    const overall = Array.isArray(weeklyAttendance) ? sumAttendance(weeklyAttendance) : undefined
    const recorded = selectedClass === 'all' ? overall
        : Array.isArray(weeklyAttendance) ? sumAttendance(weeklyAttendance.filter(row => String(row.class_id) === selectedClass))
        : undefined
    const total = recorded ? attendanceCount(recorded) : 0
    const rate = attendanceRate(recorded)
    const overallRate = attendanceRate(overall)
    const teacherMetrics = [
        { key: 'classes', label: assistant ? 'Lớp phụ trách' : 'Lớp đang quản lý', value: Array.isArray(weeklyAttendance) ? weeklyAttendance.filter(row => row.active).length : '—', tone: 'violet' },
        { key: 'sessions', label: 'Buổi dạy hôm nay', value: sessions?.length ?? '—', tone: 'sky' },
        { key: 'students', label: assistant ? 'HS cần chú ý' : 'Học sinh cần chú ý', value: attention.data?.total ?? '—', tone: 'amber' },
        { key: 'attendance', label: 'Chuyên cần tuần này', value: overallRate === null ? '—' : `${overallRate}%`, tone: 'green' },
    ] as const
    const attendanceRows = [
        { label: 'Có mặt:', value: recorded?.present ?? 0, color: '#32ab77' },
        { label: 'Vắng:', value: recorded?.absent ?? 0, color: '#fa5f76' },
    ]
    const linkStyle = 'inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[.91rem] font-semibold tracking-[-.02em] text-[#135eaa] max-[480px]:text-xs'
    const scheduleLinkStyle = assistant ? `${linkStyle} min-h-[44px] px-2 -mx-2` : linkStyle

    return (
        <main className="[--unit:clamp(.88px,100vw/1672,1px)] [--gap:calc(16*var(--unit))] w-full max-w-[1660px] mx-auto pt-[max(0px,calc(75*var(--unit)_-_62px))] pr-[calc(20*var(--unit))] pb-[calc(24*var(--unit))] pl-[calc(27*var(--unit))] text-[length:calc(14*var(--unit))] leading-[1.3] [font-synthesis:none] min-[112.5rem]:max-w-none min-[112.5rem]:px-(--lms-wide-gutter) max-[780.98px]:px-[calc(14*var(--unit))] max-[480.98px]:pt-[max(0px,calc(75*var(--unit)_-_54px))]">
            <header className="relative flex items-center isolate overflow-hidden min-h-[8rem] px-[calc(24*var(--unit))] gap-[calc(19*var(--unit))] rounded-[1.45rem] [background:linear-gradient(101deg,#132a4c,#183c6d_58%,#183c6d)] text-white max-[752.98px]:min-h-[7.4rem] max-[570.98px]:min-h-[4.9rem] max-[570.98px]:rounded-[1.15rem] max-[570.98px]:px-[.85rem] max-[570.98px]:gap-[.75rem]">
                <span className="absolute inset-[0_0_0_auto] w-[62.8%] -z-1 [mask-image:linear-gradient(90deg,transparent,#000_16%)] max-[570.98px]:w-[62%] max-[570.98px]:opacity-50 max-[570.98px]:[mask-image:linear-gradient(90deg,transparent,#000_85%)]">
                    <Image src={dashboardBanner} alt="" fill priority sizes="(max-width: 570px) 620px, (max-width: 1023px) 60vw, 65vw" className="object-fill max-[570.98px]:object-cover max-[570.98px]:object-right" />
                </span>
                <span className="grid w-[5.66rem] aspect-square flex-none place-items-center rounded-[1.25rem] [background:linear-gradient(130deg,#2e64a1,#1f3f6c)] max-[752.98px]:w-[4.25rem] max-[752.98px]:rounded-[.95rem] max-[570.98px]:w-[2.9rem] max-[570.98px]:rounded-[.8rem]">
                    <GraduationCap aria-hidden="true" className="size-[3.05rem] max-[752px]:size-9 max-[570px]:size-7" strokeWidth={1.8} />
                </span>
                <div className="relative min-w-0">
                    <h1 className="text-[length:clamp(2rem,1.4rem_+_1.2vw,2.65rem)] font-extrabold leading-[1.1] tracking-[-.02em] max-[752.98px]:text-[length:clamp(1.7rem,1.27rem_+_2.8vw,2.1rem)] max-[570.98px]:text-[1.6rem] max-[570.98px]:tracking-[-.02em]">Tổng quan</h1>
                </div>
            </header>
            {(schedule.failed || attendance.failed) && <p role="status" className="text-sm text-amber-900">
                Chưa cập nhật được {[schedule.failed && 'lịch dạy', attendance.failed && 'chuyên cần'].filter(Boolean).join(' và ')}.
                {' '}Dữ liệu hiển thị có thể đã cũ.{' '}
                <RetryButton onClick={() => {
                    if (schedule.failed) schedule.retry()
                    if (attendance.failed) attendance.retry()
                }} />
            </p>}
            <div className="grid gap-(--gap) grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] mt-(--gap) max-[980.98px]:grid-cols-[minmax(0,1fr)]">
                <section aria-label="Tổng quan" className="grid gap-(--gap) col-[1/-1] grid-cols-[repeat(4,minmax(0,1fr))] max-[980.98px]:grid-cols-[repeat(2,minmax(0,1fr))]">
                    {teacherMetrics.map(metric => {
                        const Icon = metricIcons[metric.tone]
                        return (
                            <div key={metric.key} className={`${panelBox} ${toneVars[metric.tone]} flex items-center gap-[calc(17*var(--unit))] min-h-[calc(94*var(--unit))] py-0 [background:linear-gradient(120deg,var(--tone-bg),white_115%)] text-[#10274d] max-[570.98px]:gap-[calc(8*var(--unit))]`} data-tone={metric.tone}>
                                <span className="grid place-items-center w-[calc(58*var(--unit))] aspect-square flex-none rounded-[calc(15*var(--unit))] text-[color:var(--tone-ink)] bg-[color:var(--tone-bg)] max-[570.98px]:w-[calc(38*var(--unit))]">
                                    <Icon aria-hidden="true" className="size-[55%]" strokeWidth={1.8} />
                                </span>
                                <div className="min-w-0">
                                    <p className="text-[.89rem] font-extrabold leading-[1.28] tracking-[-.02em] max-[570.98px]:text-[.8rem]">{metric.label}</p>
                                    <strong className="block text-[length:clamp(1.28rem,1.03rem_+_.75vw,1.72rem)] font-extrabold leading-[1.16] tracking-[-.02em] mt-[calc(3*var(--unit))]">{metric.value}</strong>
                                </div>
                            </div>
                        )
                    })}
                </section>

                <div className="grid gap-(--gap) min-w-0 grid-cols-[minmax(0,1fr)] content-start [@media(width>980px)]:row-span-2 [@media(width>980px)]:grid-rows-subgrid">
                    <DashboardPanel id="lich-day-hom-nay" title="Lịch dạy hôm nay" icon={CalendarDays} action={
                        <Link href="/teacher-schedule" className={`${scheduleLinkStyle} rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-4`}>
                            Xem lịch học <ChevronRight size={13} aria-hidden="true" />
                        </Link>
                    }>
                        {sessions?.length ? <ul className="border-t border-[#e2eaf7] [&>li+li]:border-t [&>li+li]:border-[#e2eaf7]">
                            {sessions.map(session => (
                                <li key={session.id} className={`flex items-center gap-[.5rem]${session.status === 'ongoing' ? ` ${ongoingRow}` : ''}`}>
                                    <Link
                                        href={{ pathname: '/teacher-schedule', query: { session: session.id, date: session.date } }}
                                        data-tone={sessionTones[session.shift]}
                                        className={`relative grid flex-1 min-w-0 grid-cols-[calc(150*var(--unit))_minmax(0,1fr)_max-content] items-center gap-[calc(24*var(--unit))] min-h-[calc(61*var(--unit))] py-[calc(3*var(--unit))] pr-0 pl-[calc(21*var(--unit))] hover:bg-[#edf4fc] focus-visible:outline-2 focus-visible:outline-[#1665ad] focus-visible:-outline-offset-2 before:content-[''] before:absolute before:inset-[calc(11*var(--unit))_auto_calc(11*var(--unit))_0] before:w-[calc(4*var(--unit))] before:rounded-[99px] before:bg-[color:var(--session-accent)] max-[570.98px]:grid-cols-[calc(108*var(--unit))_minmax(0,1fr)_max-content] max-[570.98px]:gap-[calc(10*var(--unit))] max-[570.98px]:pl-[calc(12*var(--unit))] ${toneVars[sessionTones[session.shift] as keyof typeof toneVars]}${session.status === 'ongoing' ? ` ${ongoingSession}` : ''}`}
                                    >
                                        <span className="grid place-items-center min-h-[calc(39*var(--unit))] rounded-[calc(10*var(--unit))] bg-[color:var(--session-bg)] text-[color:var(--session-ink)] text-[.82rem] font-semibold tracking-[-.02em] whitespace-nowrap">{session.timeRange}</span>
                                        <strong className="min-w-0 [overflow-wrap:anywhere] text-[.89rem] leading-tight font-extrabold tracking-[-.02em]">{session.className}</strong>
                                        <span className="justify-self-end rounded-[99px] px-[.5rem] py-[.2rem] bg-[#e9f4ff] text-[#185ba2] text-[.76rem] font-semibold whitespace-nowrap data-[status=ongoing]:bg-[#dcf5e8] data-[status=ongoing]:text-[#146342] data-[status=ended]:bg-[#e9edf2] data-[status=ended]:text-[#475569]" data-status={session.status}>
                                            {sessionStatusLabels[session.status]}
                                        </span>
                                    </Link>
                                    {session.status === 'ongoing' && (
                                        <Link
                                            href={{ pathname: '/teacher-classes', query: { attendance: session.id } }}
                                            aria-label={`Điểm danh ${session.className}, ${session.timeRange}`}
                                            className="inline-flex flex-none items-center gap-[.3rem] min-h-[1.75rem] px-[.5rem] border border-[#c6def9] rounded-[99px] bg-[#e8f3ff] text-[#124e91] text-[.76rem] font-bold whitespace-nowrap hover:bg-[#dbeeff] focus-visible:outline-2 focus-visible:outline-[#1665ad] focus-visible:outline-offset-2 pointer-coarse:min-h-[2.25rem] [@media(max-width:480px),(981px<=width<=1280px)]:ms-auto"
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
                    </DashboardPanel> : <DashboardPanel id="viec-can-lam" title="Việc cần làm" icon={SquareCheck}>
                        {tasks.failed && <p role="alert">Chưa cập nhật được công việc.{' '}
                            <RetryButton onClick={tasks.retry} />
                        </p>}
                        {!tasks.data ? !tasks.failed && <p role="status">Đang tải công việc…</p>
                            : !tasks.data.attendance.length && !tasks.data.materials.length && !tasks.data.unpaid
                                ? !tasks.failed && <p className="border-t border-[#e2eaf7] py-8 text-center text-sm text-[#536b8d]">Không có việc cần làm.</p>
                                : <ul className={listBox} aria-live="polite">
                                    {tasks.data.attendance.map(task => (
                                        <li key={'attendance-' + task.session_id}>
                                            <Link href={`/teacher-classes?attendance=${task.session_id}`} className={taskRow}>
                                                <span className={`${taskIcon} bg-[#fde7e8] text-[#af2c3b]`}><ClipboardCheck size={18} aria-hidden="true" /></span>
                                                <span className="min-w-0">
                                                    <strong className="block text-[.89rem] font-bold leading-[1.3]">{teacherClassLabel(task.class_name, task.grade)}: chưa em nào có mặt</strong>
                                                    <span className="text-[.79rem] text-[#a3201a]">Buổi {formatDayMonth(task.date)} đang tính cả lớp Vắng, học phí 0 đồng</span>
                                                </span>
                                                <span className={taskAction}>Điểm danh <ChevronRight size={14} aria-hidden="true" /></span>
                                            </Link>
                                        </li>
                                    ))}
                                    {(tasks.data.unpaid ?? 0) > 0 && <li>
                                        <Link href={`/teacher-finance?unpaid=${tasks.data.period}`} className={taskRow}>
                                            <span className={`${taskIcon} bg-[#fdf0d5] text-[#855000]`}><Wallet size={18} aria-hidden="true" /></span>
                                            <span className="min-w-0">
                                                <strong className="block text-[.89rem] font-bold leading-[1.3]">{tasks.data.unpaid} em chưa đóng đủ học phí</strong>
                                                <span className="text-[.79rem] text-[#4b607d]">Tháng {tasks.data.period.split('-').reverse().join('/')}</span>
                                            </span>
                                            <span className={taskAction}>Xem danh sách <ChevronRight size={14} aria-hidden="true" /></span>
                                        </Link>
                                    </li>}
                                    {orderTasks(tasks.data.materials, today).map(task => (
                                        <li key={task.session_id}>
                                            <Link href={`/teacher-schedule?session=${task.session_id}&date=${task.date}#tai-lieu-buoi-hoc`} className={taskRow}>
                                                <span className={`${taskIcon} ${task.date < today ? 'bg-[#edf1f7] text-[#53698a]' : 'bg-[#e5efff] text-[#1558c3]'}`}><FolderPlus size={18} aria-hidden="true" /></span>
                                                <span className="min-w-0">
                                                    <strong className="block text-[.89rem] font-bold leading-[1.3]">Khối {task.grade}, buổi {task.week} chưa có tài liệu</strong>
                                                    <span className={`text-[.79rem] ${task.date === today ? 'font-bold text-[#a14b00]' : 'text-[#4b607d]'}`}>{taskDay(task.date, today)}</span>
                                                </span>
                                                <span className={taskAction}>Thêm <ChevronRight size={14} aria-hidden="true" /></span>
                                            </Link>
                                        </li>
                                    ))}
                                </ul>}
                    </DashboardPanel>}
                </div>

                <div className="grid gap-(--gap) min-w-0 grid-cols-[minmax(0,1fr)] content-start [@media(width>980px)]:row-span-2 [@media(width>980px)]:grid-rows-subgrid">
                    <DashboardPanel id="chuyen-can-tuan-nay" title="Chuyên cần tuần này" icon={ChartNoAxesColumnIncreasing} action={
                        <label className="relative inline-flex shrink-0 items-center">
                            <span className="sr-only">Lọc chuyên cần theo lớp</span>
                            <select value={selectedClass} onChange={event => setAttendanceClass(event.target.value)}
                                title={attendanceClasses.find(row => row.id === selectedClass)?.name ?? 'Tất cả lớp'}
                                className="max-w-36 truncate cursor-pointer appearance-none pr-5 text-[.93rem] font-semibold text-[#183556]">
                                <option value="all">Tất cả lớp</option>
                                {attendanceClasses.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
                            </select>
                        </label>
                    }>
                        {attendance.failed && <p role="alert">
                            {weeklyAttendance ? 'Chưa cập nhật được chuyên cần. Đang hiển thị số liệu lần trước.' : 'Không tải được chuyên cần.'}{' '}
                            <RetryButton onClick={attendance.retry} />
                        </p>}
                        {weeklyAttendance === undefined ? (!attendance.failed && <p role="status">Đang tải chuyên cần…</p>)
                            : rate === null ? <p>Tuần này chưa có kết quả điểm danh.</p> : <div className="grid grid-cols-[calc(146*var(--unit))_minmax(0,calc(170*var(--unit)))] justify-center items-center gap-[calc(30*var(--unit))] min-h-[calc(155*var(--unit))] border-t border-[#e7edf6] [@media(width>980px)]:flex-1 [@media(width>980px)]:content-center max-[570.98px]:grid-cols-[calc(115*var(--unit))_minmax(0,calc(170*var(--unit)))] max-[570.98px]:gap-[calc(13*var(--unit))]" aria-live="polite">
                            <div className="relative grid place-content-center aspect-square text-center before:content-[''] before:absolute before:inset-0 before:rounded-[50%] before:[background:conic-gradient(from_225deg,#4d94ed,#4192e2_var(--dial-fill),#c9e1fa_var(--dial-fill)_75%,transparent_75%)] before:[mask:radial-gradient(farthest-side,transparent_77%,#000_78%)]" style={{ '--dial-fill': `${rate * .695}%` } as CSSProperties}>
                                <strong className="block text-[length:clamp(1.28rem,1.03rem_+_.75vw,1.72rem)] font-extrabold leading-[1.16] tracking-[-.02em]">{rate}%</strong><span className="text-[.86rem] font-[625] tracking-[-.02em]">Chuyên cần</span>
                            </div>
                            <ul className="grid min-w-0 gap-1.5 text-[.87rem] font-semibold tracking-[-.02em]">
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
                        <Link href="/teacher-students?attention=1" className={linkStyle}>
                            {attention.data?.total ? `Xem cả ${attention.data.total} em` : 'Xem chi tiết'} <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                    }>
                        {attention.failed && <p role="alert">
                            {watched ? 'Chưa cập nhật được cảnh báo. Đang hiển thị dữ liệu lần trước.' : 'Không tải được cảnh báo.'}{' '}
                            <RetryButton onClick={attention.retry} />
                        </p>}
                        {watched?.length ? <ul className={listBox} aria-live="polite">
                            {watched.map(student => (
                                <li key={student.id} className="grid min-h-[3.6rem] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-1 py-2">
                                    <span aria-hidden="true" className="grid size-9 place-items-center rounded-full bg-[#eaf1fb] text-[.85rem] font-bold text-[#375f8d]">
                                        {student.name.split(' ').at(-1)?.[0]}
                                    </span>
                                    <div className="min-w-0">
                                        <strong className="block text-[.89rem] font-bold leading-[1.3] [overflow-wrap:anywhere]">{student.name}</strong>
                                        <p className="text-[.79rem] leading-[1.35] text-[#4b607d]">{student.group} · HS{student.id} · <span className="font-semibold text-[#a23147]">{student.reason}</span></p>
                                    </div>
                                    <button type="button" aria-label={`${student.reminded ? 'Đã nhắc' : 'Nhắc nhở'} ${student.name}`}
                                        className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[.8rem] font-bold text-[#135eaa] enabled:cursor-pointer enabled:hover:bg-[#dfecfd] focus-visible:outline-2 focus-visible:outline-[#1665ad] disabled:text-[#64789a]"
                                        disabled={attention.failed || student.reminded || sending !== undefined}
                                        onClick={() => remind(student.id, student.version, student.name)}>
                                        {!student.reminded && <Bell size={14} aria-hidden="true" />}
                                        {student.reminded ? 'Đã nhắc' : sending === student.id ? 'Đang gửi…' : 'Nhắc nhở'}
                                    </button>
                                </li>
                            ))}
                        </ul> : !attention.failed && <p role="status" className="border-t border-[#e2eaf7] py-8 text-center text-sm text-[#536b8d]">
                            {watched ? 'Không có học sinh cần chú ý.' : 'Đang tải cảnh báo…'}
                        </p>}
                        {feedback && <p role="status" className="text-sm">{feedback}</p>}
                    </DashboardPanel>
                </div>
            </div>
        </main>
    )
}
