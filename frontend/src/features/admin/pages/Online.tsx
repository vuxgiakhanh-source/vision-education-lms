import { useState } from 'react'
import Link from 'next/link'
import {
    Users,
    ClipboardList,
    BookOpen,
    FileText,
    GraduationCap,
    TriangleAlert,
    Radio,
    ChartPie,
    Activity,
    TrendingUp,
    RefreshCw,
} from 'lucide-react'
import { Chart, date, Load, Pages, Ring, Stat, Title } from '../components/Widgets'
import { useMonitor } from '../services/useMonitor'
import { names, type OnlineData } from '../types/admin'

const devices: Record<string, string> = {
    phone: 'Điện thoại',
    desktop: 'Máy tính',
    tablet: 'Máy tính bảng',
    unknown: 'Chưa rõ',
}
const areas: Record<string, string> = {
    exams: 'Đang thi',
    practice: 'Tự luyện',
    materials: 'Xem tài liệu',
    schedule: 'Lịch học',
    other: 'Khác',
}
const initial = { classroom: '', role: '', area: '', device: '', signal: '', q: '' }
type Person = OnlineData['users'][number]
const initials = (name: string) =>
    name
        .trim()
        .split(/\s+/)
        .slice(-2)
        .map((word) => word[0])
        .join('')
        .toUpperCase()
const duration = (u: Person) =>
    u.seconds === null ? '—' : u.seconds < 60 ? u.seconds + ' giây' : Math.floor(u.seconds / 60) + ' phút'
const staff = (u: Person) => u.role === 'teacher' || u.role === 'teaching_assistant'
function Events({ data }: { data: OnlineData }) {
    const max = Math.max(1, ...data.arrivals, ...data.departures)
    return (
        <section className="box">
            <Title icon={Activity}>Tín hiệu trong 60 phút</Title>
            <div className="opLine">
                <span className="chip green">Bắt đầu</span>
                <small>Mỗi 5 phút</small>
                <span className="chip red">Hết tín hiệu</span>
            </div>
            <div className="pulseBars">
                {data.arrivals.map((v, i) => {
                    const time = data.points[i * 5 + 4][0],
                        end = data.departures[i]
                    const label = time + ' · ' + v + ' bắt đầu, ' + end + ' hết tín hiệu'
                    return (
                        <div key={i} title={label} aria-label={label} tabIndex={0}>
                            <i style={{ height: (90 * v) / max + '%' }} />
                            <i style={{ height: (90 * end) / max + '%' }} />
                            {i % 3 === 2 && <small>{time}</small>}
                        </div>
                    )
                })}
            </div>
        </section>
    )
}
export function Online({ refresh }: { refresh: number }) {
    const [pause, setPause] = useState(false)
    const stream = useMonitor('online', refresh, undefined, pause)
    const [f, set] = useState(initial)
    const [page, go] = useState(1)
    const [size, resize] = useState(8)
    const [selected, select] = useState<number>()
    const data = stream?.online
    if (!data) return <Load error={stream?.error} />
    const { users } = data
    const update = (next: typeof f) => {
        set(next)
        go(1)
        select(undefined)
    }
    const filters: [Exclude<keyof typeof f, 'q'>, string, Record<string, string>][] = [
        [
            'classroom',
            'Lớp',
            Object.fromEntries(users.flatMap((u) => (u.classroom ? [[u.classroom, u.classroom]] : []))),
        ],
        ['role', 'Vai trò', { ...names, staff: 'GV và trợ giảng' }],
        ['area', 'Hoạt động', areas],
        ['device', 'Thiết bị', devices],
        ['signal', 'Tín hiệu', { gap: 'Gián đoạn', ok: 'Liên tục' }],
    ]
    const found = users.filter(
        (u) =>
            (!f.role || (f.role === 'staff' ? staff(u) : u.role === f.role)) &&
            (!f.area || u.area === f.area) &&
            (!f.device || u.device === f.device) &&
            (!f.classroom || u.classroom === f.classroom) &&
            (!f.signal || f.signal === (u.gaps.length ? 'gap' : 'ok')) &&
            (u.name + ' #' + u.id).toLowerCase().includes(f.q.trim().toLowerCase())
    )
    const current = Math.min(page, Math.max(1, Math.ceil(found.length / size)))
    const offset = (current - 1) * size
    const shown = found.slice(offset, offset + size)
    const person = selected === undefined ? shown[0] : found.find((u) => u.id === selected)
    const cards = [
        [Users, 'Đang trực tuyến', 'Trong 60 giây', {}, users.length, 'blue'],
        [
            ClipboardList,
            'Đang thi',
            'Bài thi đang mở',
            { area: 'exams' },
            users.filter((u) => u.area === 'exams').length,
            'orange',
        ],
        [
            BookOpen,
            'Đang tự luyện',
            'Bài đang làm',
            { area: 'practice' },
            users.filter((u) => u.area === 'practice').length,
            'purple',
        ],
        [
            FileText,
            'Xem tài liệu',
            'Trang tài liệu',
            { area: 'materials' },
            users.filter((u) => u.area === 'materials').length,
            'green',
        ],
        [GraduationCap, 'GV và trợ giảng', 'Đang trực tuyến', { role: 'staff' }, users.filter(staff).length, 'blue'],
        [
            TriangleAlert,
            'Gián đoạn',
            'Trong 60 phút',
            { signal: 'gap' },
            users.filter((u) => u.gaps.length).length,
            'red',
        ],
    ] as const
    return (
        <>
            <div className="stats opStats">
                {cards.map(([icon, title, note, filter, value, color]) => (
                    <Stat
                        key={title}
                        {...{ icon, title, note, value, color }}
                        action={{
                            pressed: JSON.stringify(f) === JSON.stringify({ ...initial, ...filter }),
                            select: () => update({ ...initial, ...filter }),
                        }}
                    />
                ))}
            </div>
            <div className="opGrid liveGrid">
                <section className="box">
                    <div className="opLine">
                        <input
                            type="search"
                            placeholder="Tìm theo tên, ID…"
                            aria-label="Tìm người trực tuyến"
                            value={f.q}
                            onChange={(e) => update({ ...f, q: e.target.value })}
                        />
                        <small role="status">
                            {pause ? 'Đã tạm dừng' : stream?.live ? 'SSE · Trực tiếp' : stream?.error || 'Đang kết nối'}{' '}
                            · {new Date(data.at).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                        </small>
                        <button className="chip" aria-pressed={!pause} onClick={() => setPause(!pause)}>
                            <RefreshCw size={15} />
                            {pause ? 'Tiếp tục' : 'Tự động cập nhật'}
                        </button>
                    </div>
                    <div className="liveFilters">
                        {filters.map(([key, label, items]) => (
                            <select
                                aria-label={label}
                                key={key}
                                value={f[key]}
                                onChange={(e) => update({ ...f, [key]: e.target.value })}
                            >
                                <option value="">{label} · Tất cả</option>
                                {f[key] && !items[f[key]] && <option>{f[key]}</option>}
                                {Object.entries(items).map(([k, v]) => (
                                    <option value={k} key={k}>
                                        {v}
                                    </option>
                                ))}
                            </select>
                        ))}
                    </div>
                    <Title icon={Radio}>Người dùng trực tuyến ({found.length})</Title>
                    <div className="scroll">
                        <table>
                            <thead>
                                <tr>
                                    {[
                                        'STT',
                                        'Người dùng',
                                        'Vai trò',
                                        'Hoạt động',
                                        'Thiết bị',
                                        'Trực tuyến',
                                        'Tín hiệu',
                                    ].map((t) => (
                                        <th key={t}>{t}</th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((u, i) => (
                                    <tr key={u.id} onClick={() => select(u.id)} aria-selected={person?.id === u.id}>
                                        <td>{offset + i + 1}</td>
                                        <td>
                                            <button className="person" onClick={() => select(u.id)}>
                                                <span className="avatar" aria-hidden>
                                                    {initials(u.name)}
                                                </span>
                                                <span>
                                                    <b>{u.name}</b>
                                                    <small> #{u.id}</small>
                                                </span>
                                            </button>
                                        </td>
                                        <td>
                                            <span className="chip">{names[u.role]}</span>
                                        </td>
                                        <td>
                                            <span className={'chip ' + (u.area === 'exams' ? 'purple' : 'green')}>
                                                {areas[u.area]}
                                            </span>
                                        </td>
                                        <td>{devices[u.device]}</td>
                                        <td>{duration(u)}</td>
                                        <td>
                                            <span className={'chip ' + (u.gaps.length ? 'orange' : 'green')}>
                                                {u.gaps.length ? 'Gián đoạn' : 'Liên tục'}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {!found.length && <div className="empty">Không có người dùng phù hợp</div>}
                    <Pages
                        page={current}
                        total={found.length}
                        size={size}
                        change={(n) => {
                            go(n)
                            select(undefined)
                        }}
                        resize={(n) => {
                            resize(n)
                            go(1)
                            select(undefined)
                        }}
                    />
                </section>
                <section className="box">
                    {person ? (
                        <>
                            <div className="opLine">
                                <div className="person">
                                    <span className="avatar" aria-hidden>
                                        {initials(person.name)}
                                    </span>
                                    <span>
                                        <b>{person.name}</b>
                                        <small> #{person.id}</small>
                                    </span>
                                </div>
                                <span className={'chip ' + (pause || !stream?.live ? '' : 'green')}>
                                    {pause || !stream?.live ? 'Lần cập nhật cuối' : 'Đang trực tuyến'}
                                </span>
                            </div>
                            {person.area === 'exams' && (
                                <p className="metricDetail">
                                    Học sinh đang thi. Khóa tài khoản có thể làm gián đoạn bài thi.
                                </p>
                            )}
                            <dl className="opList">
                                {Object.entries({
                                    Lớp: person.classroom || '—',
                                    'Hoạt động': areas[person.area],
                                    'Đăng nhập gần nhất': date(person.login),
                                    'Trực tuyến': duration(person),
                                    'Tín hiệu gần nhất': date(person.seen),
                                    'Thiết bị gần nhất': [devices[person.device], person.browser]
                                        .filter(Boolean)
                                        .join(' · '),
                                    'IP ghi nhận': person.ip || '—',
                                    'Phiên đăng nhập': person.sessions,
                                }).map(([label, v]) => (
                                    <div key={label}>
                                        <dt>{label}</dt>
                                        <dd>{v}</dd>
                                    </div>
                                ))}
                            </dl>
                            <details>
                                <summary>Gián đoạn trong 60 phút ({person.gaps.length})</summary>
                                {person.gaps.map((t) => (
                                    <div key={t}>{date(t)}</div>
                                ))}
                                Tab ẩn quá 60 giây cũng có thể mất tín hiệu.
                            </details>
                            <div className="opLine">
                                <Link className="btn" href={'/admin/accounts?q=%23' + person.id}>
                                    Hồ sơ & quản lý phiên
                                </Link>
                                <Link className="btn" href={'/admin/journal?actor=' + person.id}>
                                    Xem nhật ký
                                </Link>
                            </div>
                        </>
                    ) : (
                        <p className="empty">
                            {selected
                                ? 'Tài khoản đã rời danh sách. Chọn lại một người dùng.'
                                : 'Chọn người dùng để xem chi tiết'}
                        </p>
                    )}
                </section>
            </div>
            <div className="grid3">
                <section className="box">
                    <Title
                        icon={TrendingUp}
                        extra={<span className="chip">Đỉnh {Math.max(...data.points.map((p) => p[1]))}</span>}
                    >
                        Trực tuyến · 60 phút
                    </Title>
                    <Chart points={data.points} unit="người" />
                </section>
                <section className="box">
                    <Title icon={ChartPie}>Thiết bị gần nhất</Title>
                    <Ring
                        items={Object.entries(devices).map(([k, v]) => [v, users.filter((u) => u.device === k).length])}
                        label="tài khoản"
                    />
                </section>
                <Events data={data} />
            </div>
        </>
    )
}
