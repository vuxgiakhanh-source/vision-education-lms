import { summaryArrow } from '../../../components/selectArrowClasses'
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
import { Chart, Ring } from '../components/Charts'
import { avatar, button, chip, date, empty, Load, opLine, Pages, panel, Stat, Title } from '../components/Widgets'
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
const cell = 'pl-[6px]! pr-[6px]!'
const narrow = cell + ' max-[700.98px]:hidden'
const personAvatar = avatar + ' h-[34px] w-[34px] text-[14px] [background:#d8eaff]! text-[#0055c4]! max-[720.98px]:hidden'
const personCls = 'flex max-w-[235px] items-center gap-[8px] text-left font-[700] whitespace-normal wrap-anywhere'
const btnLink =
    button + ' [border:1px_solid_#bdd5fe] [background:#f5faff] text-[color:var(--blue)] hover:underline'
const filterBox =
    'text-ellipsis max-[700.98px]:text-[12px]! max-[700.98px]:px-[6px]!'
function Events({ data }: { data: OnlineData }) {
    const max = Math.max(1, ...data.arrivals, ...data.departures)
    return (
        <section className={panel + ' max-[1260.98px]:col-span-full'}>
            <Title icon={Activity}>Tín hiệu trong 60 phút</Title>
            <div className={opLine}>
                <span className={chip('green', { pad: '[padding:6px_10px]' })}>Bắt đầu</span>
                <small>Mỗi 5 phút</small>
                <span className={chip('red', { pad: '[padding:6px_10px]' })}>Hết tín hiệu</span>
            </div>
            <div className="[margin:4px_12px_26px_0] flex h-[115px] gap-[2%] [border-bottom:1px_solid_#d5e0ef] [background:repeating-linear-gradient(0deg,transparent_0_27px,#e8effa_28px)]">
                {data.arrivals.map((v, i) => {
                    const time = data.points[i * 5 + 4][0],
                        end = data.departures[i]
                    const label = time + ' · ' + v + ' bắt đầu, ' + end + ' hết tín hiệu'
                    return (
                        <div
                            key={i}
                            className="relative flex flex-1 [align-items:end] justify-center gap-[2px]"
                            title={label}
                            aria-label={label}
                            tabIndex={0}
                        >
                            <i className="w-[34%] [border-radius:4px_4px_0_0] [background:#21c59c]" style={{ height: (90 * v) / max + '%' }} />
                            <i className="w-[34%] [border-radius:4px_4px_0_0] [background:#ff707e]" style={{ height: (90 * end) / max + '%' }} />
                            {i % 3 === 2 && <small className="absolute top-[100%] text-[11px]!">{time}</small>}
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
            <div className="grid gap-[var(--gap)] max-[720.98px]:grid-cols-[repeat(2,minmax(0,1fr))] min-[721px]:max-[1260.98px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[1261px]:grid-cols-[repeat(6,minmax(0,1fr))]">
                {cards.map(([icon, title, note, filter, value, color]) => (
                    <Stat
                        key={title}
                        kind="live"
                        {...{ icon, title, note, value, color }}
                        action={{
                            pressed: JSON.stringify(f) === JSON.stringify({ ...initial, ...filter }),
                            select: () => update({ ...initial, ...filter }),
                        }}
                    />
                ))}
            </div>
            <div className="grid gap-[var(--gap)] text-[13px] min-[1151px]:grid-cols-[minmax(0,1.95fr)_minmax(340px,1fr)] max-[1150.98px]:grid-cols-[minmax(0,1fr)]">
                <section className={panel + ' wrap-anywhere'}>
                    <div className={opLine}>
                        <input
                            className="min-w-[140px]! rounded-[24px]! min-[701px]:flex-1 max-[700.98px]:[flex:1_1_100%]"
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
                        <button className={chip('', { pad: 'gap-[6px] [padding:6px_10px]' })} aria-pressed={!pause} onClick={() => setPause(!pause)}>
                            <RefreshCw size={15} />
                            {pause ? 'Tiếp tục' : 'Tự động cập nhật'}
                        </button>
                    </div>
                    <div className="[margin:12px_0] grid gap-[8px] min-[651px]:grid-cols-[repeat(auto-fit,minmax(112px,1fr))] max-[650.98px]:grid-cols-[repeat(2,minmax(0,1fr))]">
                        {filters.map(([key, label, items], i) => (
                            <select
                                className={filterBox + (i === filters.length - 1 ? ' max-[700.98px]:col-span-full' : '')}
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
                    <div className="max-h-[505px] overflow-auto">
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
                                    ].map((t, i) => (
                                        <th key={t} className={[0, 2, 4, 5, 6].includes(i) ? narrow : cell}>
                                            {t}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((u, i) => (
                                    <tr
                                        key={u.id}
                                        className="aria-selected:bg-[#e6f1ff]! hover:bg-[#e6f1ff]!"
                                        onClick={() => select(u.id)}
                                        aria-selected={person?.id === u.id}
                                    >
                                        <td className={narrow}>{offset + i + 1}</td>
                                        <td className={cell}>
                                            <button className={personCls} onClick={() => select(u.id)}>
                                                <span className={personAvatar} aria-hidden>
                                                    {initials(u.name)}
                                                </span>
                                                <span>
                                                    <b>{u.name}</b>
                                                    <small className="m-0! text-left whitespace-nowrap max-[720.98px]:text-[11px]!"> #{u.id}</small>
                                                </span>
                                            </button>
                                        </td>
                                        <td className={narrow}>
                                            <span className={chip()}>{names[u.role]}</span>
                                        </td>
                                        <td className={cell}>
                                            <span className={chip(u.area === 'exams' ? 'purple' : 'green')}>
                                                {areas[u.area]}
                                            </span>
                                        </td>
                                        <td className={narrow}>{devices[u.device]}</td>
                                        <td className={narrow}>{duration(u)}</td>
                                        <td className={narrow}>
                                            <span className={chip(u.gaps.length ? 'orange' : 'green')}>
                                                {u.gaps.length ? 'Gián đoạn' : 'Liên tục'}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {!found.length && <div className={empty}>Không có người dùng phù hợp</div>}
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
                <section className={panel + ' wrap-anywhere'}>
                    {person ? (
                        <>
                            <div className={opLine}>
                                <div className={personCls + ' min-w-0 text-[17px]'}>
                                    <span className={personAvatar} aria-hidden>
                                        {initials(person.name)}
                                    </span>
                                    <span>
                                        <b>{person.name}</b>
                                        <small className="m-0! whitespace-nowrap max-[720.98px]:text-[11px]!"> #{person.id}</small>
                                    </span>
                                </div>
                                <span className={chip(pause || !stream?.live ? '' : 'green', { pad: '[padding:6px_10px]' })}>
                                    {pause || !stream?.live ? 'Lần cập nhật cuối' : 'Đang trực tuyến'}
                                </span>
                            </div>
                            {person.area === 'exams' && (
                                <p className="rounded-[12px] [background:#f1f6ff] [padding:6px_12px_10px] text-[13px] text-[color:var(--muted)]">
                                    Học sinh đang thi. Khóa tài khoản có thể làm gián đoạn bài thi.
                                </p>
                            )}
                            <dl>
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
                                    <div key={label} className={opLine}>
                                        <dt>{label}</dt>
                                        <dd className="max-w-full font-[650] wrap-anywhere">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                            <details className="[padding:8px_0] [border-bottom:1px_solid_#e6edf7]">
                                <summary className={`${summaryArrow} text-[color:var(--blue)]`}>Gián đoạn trong 60 phút ({person.gaps.length})</summary>
                                {person.gaps.map((t) => (
                                    <div key={t}>{date(t)}</div>
                                ))}
                                Tab ẩn quá 60 giây cũng có thể mất tín hiệu.
                            </details>
                            <div className={opLine}>
                                <Link className={btnLink} href={'/admin/accounts?q=%23' + person.id}>
                                    Hồ sơ & quản lý phiên
                                </Link>
                                <Link className={btnLink} href={'/admin/journal?actor=' + person.id}>
                                    Xem nhật ký
                                </Link>
                            </div>
                        </>
                    ) : (
                        <p className={empty}>
                            {selected
                                ? 'Tài khoản đã rời danh sách. Chọn lại một người dùng.'
                                : 'Chọn người dùng để xem chi tiết'}
                        </p>
                    )}
                </section>
            </div>
            <div className="grid gap-[var(--gap)] min-[1261px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[721px]:max-[1260.98px]:grid-cols-[repeat(2,minmax(0,1fr))] max-[720.98px]:grid-cols-[minmax(0,1fr)]">
                <section className={panel}>
                    <Title
                        icon={TrendingUp}
                        extra={<span className={chip()}>Đỉnh {Math.max(...data.points.map((p) => p[1]))}</span>}
                    >
                        Trực tuyến · 60 phút
                    </Title>
                    <Chart points={data.points} unit="người" />
                </section>
                <section className={panel}>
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
