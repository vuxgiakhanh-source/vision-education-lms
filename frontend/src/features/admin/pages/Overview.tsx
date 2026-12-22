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
import { Chart, date, Load, num, Period, Ring, Stat, Title } from '../components/Widgets'
import { useMonitor } from '../services/useMonitor'
import type { Alert } from '../types/admin'

const periods = { '1': 'Hôm nay', '7': '7 ngày', '30': '30 ngày' }

export function Alerts({ items, history = false }: { items: Alert[]; history?: boolean }) {
    return (
        <div className="scroll alertTable">
            <table>
                <thead>
                    <tr>
                        <th>Thời gian</th>
                        <th>Sự kiện / Mô tả</th>
                        <th>Trạng thái</th>
                    </tr>
                </thead>
                <tbody>
                    {items.map((a, i) => (
                        <tr key={i}>
                            <td>
                                <TriangleAlert aria-hidden="true" size={17} />
                                {date(a.at)}
                            </td>
                            <td>
                                <b>{a.message}</b>
                            </td>
                            <td>
                                <span className={'chip ' + (history ? '' : 'red')}>
                                    {history ? 'Đã ghi nhận' : 'Đang cảnh báo'}
                                </span>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {!items.length && <p className="empty">Chưa có cảnh báo được ghi nhận</p>}
        </div>
    )
}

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
            <div className="stamp">
                <span role="status" className={'chip ' + (stream?.live ? 'green' : 'orange')}>
                    {failure || (stream?.live ? 'Kết nối SSE' : 'Đang kết nối SSE…')}
                </span>
                <span>Cập nhật lúc {date(s.at)}</span>
            </div>
            <div className={'stats ' + (root ? '' : 'five')}>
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
                <Stat icon={BookOpen} title="Đang tự luyện" value={num(g.practice || 0)} note="Lượt còn thời gian" />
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
                                <span className="alertNote">Cần kiểm tra</span>
                            ) : (
                                'Chưa có cảnh báo'
                            )
                        }
                    />
                )}
            </div>
            <div className="grid2">
                <section className="box">
                    <Title
                        icon={TrendingUp}
                        extra={<Period values={periods} selected={shownChart} onChange={setChart} />}
                    >
                        Số người online theo thời gian
                    </Title>
                    <Chart points={s.points} unit={shownChart === '1' ? 'đỉnh 5 phút' : 'đỉnh ngày'} />
                </section>
                <section className="box">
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
                            <div key={x} className="line activityLine">
                                <span className={'symbol ' + ['blue', 'blue', 'purple', 'green'][i]}>
                                    <Icon size={17} />
                                </span>
                                {x}
                                <strong>{num(v)}</strong>
                                <span
                                    className={'chip ' + (diff && diff > 0 ? 'green' : diff && diff < 0 ? 'red' : '')}
                                >
                                    {diff === null ? '—' : (diff > 0 ? '+' : '') + num(diff) + '%'}
                                </span>
                            </div>
                        )
                    })}
                </section>
            </div>
            <div className={root ? 'grid3' : 'grid2'}>
                <section className="box">
                    <Title
                        icon={ChartPie}
                        extra={
                            <button className="viewMode" onClick={() => setDistribution(!distribution)}>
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
                <section className="box">
                    <Title icon={Trophy}>Đỉnh đồng thời</Title>
                    <div className="peaks">
                        {[s.today, s.peak].map(([value, time], i) => (
                            <div key={i}>
                                {i ? <Crown size={19} /> : <Users size={19} />}
                                <strong>{num(value)}</strong>
                                <b>{i ? 'Kỷ lục toàn thời gian' : 'Đỉnh hôm nay'}</b>
                                <small>{date(time)}</small>
                            </div>
                        ))}
                    </div>
                </section>
                {root && (
                    <section className="box">
                        <Title icon={Activity} extra={<Link href="/admin/monitor">Xem chi tiết →</Link>}>
                            Tình trạng hệ thống
                        </Title>
                        {!sys && failure ? (
                            <Load error={failure} />
                        ) : (
                            <div className="health">
                                {services.map(([name, state]) => (
                                    <div className={state ? '' : 'waiting'} key={name}>
                                        {name}
                                        <span className={'chip ' + (state ? 'green' : 'orange')}>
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
                <section className="box">
                    <Title icon={TriangleAlert} extra={<Link href="/admin/monitor#alerts">Xem tất cả →</Link>}>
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
