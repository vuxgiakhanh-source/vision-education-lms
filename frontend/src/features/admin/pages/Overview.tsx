import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
    Shield,
    UserRound,
    Activity,
    BookOpen,
    CalendarDays,
    ChartPie,
    ClipboardList,
    Crown,
    GraduationCap,
    Radio,
    TrendingUp,
    TriangleAlert,
    Trophy,
    Users,
} from 'lucide-react'
import { Chart, Ring } from '../components/Charts'
import { chip, date, empty, lineRow, Load, num, panel, Period, Stat, Title } from '../components/Widgets'
import { useMonitor } from '../services/useMonitor'
import type { Alert } from '../types/admin'

const periods = { '1': 'Hôm nay', '7': '7 ngày', '30': '30 ngày' }

export function Alerts({ items, history = false }: { items: Alert[]; history?: boolean }) {
    return (
        <div className="@container overflow-auto">
            <table className="@max-[450.98px]:block">
                <thead className="@max-[450.98px]:hidden">
                    <tr className="@max-[450.98px]:grid @max-[450.98px]:grid-cols-[minmax(0,1fr)_auto] @max-[450.98px]:gap-[5px] @max-[450.98px]:[border-bottom:1px_solid_var(--line)] @max-[450.98px]:[padding:10px_0]">
                        <th className="[padding:5px_10px]!">Thời gian</th>
                        <th className="[padding:5px_10px]!">Sự kiện / Mô tả</th>
                        <th className="[padding:5px_10px]!">Trạng thái</th>
                    </tr>
                </thead>
                <tbody className="@max-[450.98px]:block">
                    {items.map((a, i) => (
                        <tr
                            key={i}
                            className="@max-[450.98px]:grid @max-[450.98px]:grid-cols-[minmax(0,1fr)_auto] @max-[450.98px]:gap-[5px] @max-[450.98px]:[border-bottom:1px_solid_var(--line)] @max-[450.98px]:[padding:10px_0]"
                        >
                            <td className={alertCell + ' w-[18%] @max-[450.98px]:w-auto'}>
                                <TriangleAlert
                                    aria-hidden="true"
                                    size={17}
                                    className="mr-[12px] inline-block text-[#ef6800] @max-[450.98px]:mr-[3px] @max-[450.98px]:w-[14px]"
                                />
                                {date(a.at)}
                            </td>
                            <td className={alertCell + ' @max-[450.98px]:col-span-full @max-[450.98px]:[grid-row:2]'}>
                                <b>{a.message}</b>
                            </td>
                            <td className={alertCell + ' w-[18%] @max-[450.98px]:w-auto'}>
                                <span
                                    className={chip(history ? '' : 'red', {
                                        extra: '@max-[450.98px]:text-[11px] @max-[450.98px]:[padding:2px_6px]',
                                    })}
                                >
                                    {history ? 'Đã ghi nhận' : 'Đang cảnh báo'}
                                </span>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {!items.length && <p className={empty}>Chưa có cảnh báo được ghi nhận</p>}
        </div>
    )
}

const alertCell =
    '[padding:5px_10px]! @max-[450.98px]:p-0! @max-[450.98px]:[border:0]! @max-[450.98px]:text-[12px] @max-[450.98px]:whitespace-normal'
const link = 'text-[13px] font-[650] text-[color:var(--blue)] hover:underline'
const peakIcon = '[margin:auto_7px_auto_auto] inline-block text-[#086bff]'
const grid2 =
    'grid gap-[var(--gap)] min-[1261px]:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] min-[1021px]:max-[1260.98px]:grid-cols-[1fr_1fr] max-[1020.98px]:grid-cols-[minmax(0,1fr)]'

export function Overview({ root, refresh }: { root: boolean; refresh: number }) {
    const router = useRouter()
    const [distribution, setDistribution] = useState(false)
    const [days, setDays] = useState('1')
    const [chart, setChart] = useState('1')
    const query = 'days=' + days + '&chart=' + chart
    const stream = useMonitor(query, refresh, query)
    const { summary: s, data: sys, error: failure } = stream ?? {}
    if (!s) return <Load error={failure} />
    const shown = new URLSearchParams(stream?.minutes)
    const shownDays = shown.get('days') || days
    const shownChart = shown.get('chart') || chart
    const g = s.groups
    const labels = ['Học sinh', 'Giáo viên', 'Trợ giảng', 'Admin']
    const roleKeys = ['student', 'teacher', 'teaching_assistant', 'admin']
    const d = sys?.data
    const services: [string, boolean | undefined][] = [
        ['Backend', d ? true : undefined],
        ['Frontend', true],
        ['MySQL', d ? true : undefined],
        ['SSE', d?.streams != null ? d.streams > 0 : undefined],
        ['Sweeper', d?.at ? d.sweeper : undefined],
    ]
    return (
        <>
            <div className="flex flex-wrap items-center gap-[7px] text-[12px] text-[color:var(--muted)] min-[721px]:justify-end max-[1260.98px]:m-0 max-[720.98px]:w-auto max-[720.98px]:justify-start max-[720.98px]:gap-[6px]">
                <span
                    role="status"
                    className={chip(stream?.live ? 'green' : 'orange', { extra: 'h-auto max-w-full whitespace-normal!' })}
                >
                    {failure || (stream?.live ? 'Kết nối SSE' : 'Đang kết nối SSE…')}
                </span>
                <span>Cập nhật lúc {date(s.at)}</span>
            </div>
            <div
                className={
                    'grid gap-[var(--gap)] max-[720.98px]:grid-cols-[repeat(2,minmax(0,1fr))] min-[721px]:max-[1260.98px]:grid-cols-[repeat(3,minmax(0,1fr))] ' +
                    (root ? 'min-[1261px]:grid-cols-[repeat(6,minmax(0,1fr))]' : 'min-[1261px]:grid-cols-[repeat(5,minmax(0,1fr))]')
                }
            >
                <Stat icon={Users} title="Tổng tài khoản" value={num(s.total)} note="Toàn trung tâm" />
                <Stat
                    icon={GraduationCap}
                    title="Học sinh đang học"
                    value={num(s.studying)}
                    note={'Trong ' + num(s.students) + ' học sinh'}
                    color="purple"
                />
                <Stat
                    icon={Radio}
                    title="Người online"
                    action={root ? { pressed: false, select: () => router.push('/admin/online') } : undefined}
                    trend={s.points.slice(-14).map((p) => p[1])}
                    value={num(s.online)}
                    note="Trong 60 giây qua"
                    color="green"
                />
                <Stat
                    icon={ClipboardList}
                    title="Đang thi"
                    value={num(g.exams || 0)}
                    note={s.rooms + ' kỳ thi đang mở'}
                    color="orange"
                />
                <Stat icon={BookOpen} title="Đang tự luyện" value={num(g.practice || 0)} note="Lượt còn thời gian" wide={!root} />
                {root && (
                    <Stat
                        icon={TriangleAlert}
                        title="Cảnh báo hệ thống"
                        color="red"
                        value={d?.at ? s.alerts?.length : '—'}
                        trend={sys?.samples.slice(-15).map((sample) => sample.alerts?.length || 0)}
                        note={
                            !d?.at ? (
                                'Chờ mẫu giám sát'
                            ) : s.alerts?.length ? (
                                <span className="text-[#dd1427]">Cần kiểm tra</span>
                            ) : (
                                'Chưa có cảnh báo'
                            )
                        }
                    />
                )}
            </div>
            <div className={grid2}>
                <section className={panel}>
                    <Title
                        icon={TrendingUp}
                        extra={<Period values={periods} selected={shownChart} onChange={setChart} />}
                    >
                        Số người online theo thời gian
                    </Title>
                    <Chart points={s.points} unit={shownChart === '1' ? 'đỉnh 5 phút' : 'đỉnh ngày'} />
                </section>
                <section className={panel}>
                    <Title
                        icon={CalendarDays}
                        extra={<Period values={periods} selected={shownDays} onChange={setDays} />}
                    >
                        {shownDays === '1' ? 'Hoạt động hôm nay' : 'Hoạt động theo vai trò'}
                    </Title>
                    {labels.map((x, i) => {
                        const Icon = [GraduationCap, UserRound, Users, Shield][i]
                        const v = s.active_roles[roleKeys[i]] || 0,
                            old = s.previous_roles[roleKeys[i]] || 0,
                            diff = old ? Math.round((v / old - 1) * 1000) / 10 : null
                        return (
                            <div key={x} className={lineRow + ' [padding:3px_0] font-[600]'}>
                                <span className="grid h-[26px] w-[44px] flex-none place-items-center rounded-[12px] [background:#eaf2ff] text-[16px] font-[800] text-[color:var(--blue)]">
                                    <Icon size={17} />
                                </span>
                                {x}
                                <strong className="ml-auto text-[17px] font-[800]">{num(v)}</strong>
                                <span
                                    className={chip(diff && diff > 0 ? 'green' : diff && diff < 0 ? 'red' : '', {
                                        extra: 'min-w-[54px] justify-center',
                                    })}
                                >
                                    {diff === null ? '—' : (diff > 0 ? '+' : '') + num(diff) + '%'}
                                </span>
                            </div>
                        )
                    })}
                </section>
            </div>
            <div
                className={
                    root
                        ? 'grid gap-[var(--gap)] min-[1261px]:grid-cols-[1fr_1fr_1.18fr] min-[721px]:max-[1260.98px]:grid-cols-[repeat(2,minmax(0,1fr))] max-[720.98px]:grid-cols-[minmax(0,1fr)]'
                        : grid2
                }
            >
                <section className={panel}>
                    <Title
                        icon={ChartPie}
                        extra={
                            <button className="text-[13px] text-[color:var(--blue)]" onClick={() => setDistribution(!distribution)}>
                                {distribution ? 'Theo vai trò' : 'Theo hoạt động'}
                            </button>
                        }
                    >
                        {distribution ? 'Hoạt động hiện tại' : 'Online theo vai trò'}
                    </Title>
                    <Ring
                        label="online"
                        items={
                            distribution
                                ? Object.entries({
                                      'Đang thi': g.exams || 0,
                                      'Đang tự luyện': g.practice || 0,
                                      'Mục tài liệu': g.materials || 0,
                                      'Xem lịch': g.schedule || 0,
                                      'Hoạt động khác': g.other || 0,
                                  })
                                : labels.map((label, i) => [label, s.by_role[roleKeys[i]] || 0])
                        }
                    />
                </section>
                <section className={panel}>
                    <Title icon={Trophy}>Đỉnh đồng thời</Title>
                    <div className="mt-[9px] flex items-center min-[721px]:gap-[16px] max-[720.98px]:gap-[7px] max-[720.98px]:text-[12px]">
                        {[s.today, s.peak].map(([value, time], i) => (
                            <div
                                key={i}
                                className={
                                    'flex-1 rounded-[14px] p-[6px] text-center font-[650] wrap-anywhere ' +
                                    (i
                                        ? '[background:linear-gradient(145deg,#ffffff,#edf3ff)] text-[#0c3873]'
                                        : '[background:linear-gradient(145deg,#fafdff,#e4efff)] text-[#0f408a]')
                                }
                            >
                                {i ? <Crown size={19} className={peakIcon} /> : <Users size={19} className={peakIcon} />}
                                <strong className="[margin:0_0_4px] inline-block text-[length:clamp(22px,1.65vw,31px)] font-[800] tracking-[-0.045em] leading-[1.2]">
                                    {num(value)}
                                </strong>
                                <b className="block">{i ? 'Kỷ lục toàn thời gian' : 'Đỉnh hôm nay'}</b>
                                <small>{date(time)}</small>
                            </div>
                        ))}
                    </div>
                </section>
                {root && (
                    <section className={panel + ' max-[1260.98px]:col-span-full'}>
                        <Title
                            icon={Activity}
                            extra={
                                <Link className={link} href="/admin/monitor">
                                    Xem chi tiết →
                                </Link>
                            }
                        >
                            Tình trạng hệ thống
                        </Title>
                        {!sys && failure ? (
                            <Load error={failure} />
                        ) : (
                            <div className="[margin:18px_0] grid gap-[6px] min-[1451px]:grid-cols-[repeat(5,minmax(0,1fr))] min-[1021px]:max-[1450.98px]:grid-cols-[repeat(auto-fit,minmax(73px,1fr))] min-[721px]:max-[1020.98px]:grid-cols-[repeat(5,minmax(0,1fr))] max-[720.98px]:grid-cols-[repeat(auto-fit,minmax(78px,1fr))]">
                                {services.map(([name, state]) => (
                                    <div
                                        className={
                                            'grid place-items-center gap-[7px] rounded-[12px] [padding:10px_2px] text-[12px] font-[700] ' +
                                            (state ? '[background:#edf9f0]' : '[background:#fff6e6]')
                                        }
                                        key={name}
                                    >
                                        {name}
                                        <span className={chip(state ? 'green' : 'orange', { pad: 'p-[4px]', dot: 'hide' })}>
                                            {state === undefined
                                                ? 'Chờ mẫu'
                                                : state
                                                  ? 'Đang chạy'
                                                  : name === 'SSE'
                                                    ? '0 kết nối'
                                                    : 'Kiểm tra'}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                )}
            </div>
            {root && (
                <section className={panel}>
                    <Title
                        icon={TriangleAlert}
                        iconClass="text-[#ef2525]!"
                        extra={
                            <Link className={link} href="/admin/monitor#alerts">
                                Xem tất cả →
                            </Link>
                        }
                    >
                        Cảnh báo gần đây
                    </Title>
                    {!sys && failure ? (
                        <Load error={failure} />
                    ) : (
                        <Alerts
                            items={s.alerts?.length ? s.alerts : (sys?.history || []).slice(0, 5)}
                            history={!s.alerts?.length}
                        />
                    )}
                </section>
            )}
        </>
    )
}
