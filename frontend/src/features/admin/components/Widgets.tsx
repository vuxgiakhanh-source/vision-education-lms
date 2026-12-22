import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X, type LucideIcon } from 'lucide-react'

export const num = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })
export function date(value?: string | null) {
    return value
        ? new Date(value).toLocaleString('vi-VN', {
              timeZone: 'Asia/Ho_Chi_Minh',
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : '—'
}
export function Load({ error }: { error?: string }) {
    return (
        <div className="box empty" role={error ? 'alert' : 'status'}>
            {error || 'Đang tải dữ liệu…'}
        </div>
    )
}
export function Title({ icon: Icon, children, extra }: { icon: LucideIcon; children: ReactNode; extra?: ReactNode }) {
    return (
        <div className="head">
            <h2>
                <Icon size={20} />
                {children}
            </h2>
            {extra}
        </div>
    )
}
function Spark({ values }: { values: number[] }) {
    const id = useId()
    if (values.length < 2) return null
    const low = Math.min(...values),
        high = Math.max(...values)
    const line = values
        .map(
            (v, i) => (i * 64) / (values.length - 1) + ',' + (high === low ? 15 : 26 - (22 * (v - low)) / (high - low))
        )
        .join(' ')
    return (
        <svg className="spark" aria-hidden="true" viewBox="0 0 64 32" preserveAspectRatio="none">
            <defs>
                <linearGradient id={id} x2="0" y2="1">
                    <stop stopColor="currentColor" stopOpacity=".26" />
                    <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
                </linearGradient>
            </defs>
            <polygon points={'0,32 ' + line + ' 64,32'} fill={'url(#' + id + ')'} />
            <polyline points={line} fill="none" stroke="currentColor" strokeWidth="1.7" />
        </svg>
    )
}
export function Stat({
    icon: Icon,
    title,
    value,
    note,
    trend = [],
    color = 'blue',
    action,
}: {
    icon: LucideIcon
    title: string
    value: ReactNode
    note: ReactNode
    trend?: number[]
    color?: string
    action?: { pressed: boolean; select: () => void }
}) {
    const className = 'stat box ' + color
    const content = (
        <>
            <span className="symbol">
                <Icon size={21} />
            </span>
            <span className="statText">
                <b>{title}</b>
                <strong>{value}</strong>
                <small>{note}</small>
            </span>
            <Spark values={trend} />
        </>
    )
    if (!action) return <div className={className}>{content}</div>
    return (
        <button type="button" className={className} aria-pressed={action.pressed} onClick={action.select}>
            {content}
        </button>
    )
}
export function Period({
    values,
    selected,
    onChange,
}: {
    values: Record<string, string>
    selected: string
    onChange: (v: string) => void
}) {
    return (
        <div className="period">
            {Object.entries(values).map(([v, name]) => (
                <button key={v} aria-pressed={selected === v} onClick={() => onChange(v)}>
                    {name}
                </button>
            ))}
        </div>
    )
}
export function Pages({
    page,
    total,
    size,
    change,
    resize,
}: {
    page: number
    total: number
    size: number
    change: (v: number) => void
    resize: (v: number) => void
}) {
    const max = Math.max(1, Math.ceil(total / size))
    return (
        <div className="pager">
            <span>
                {total ? (page - 1) * size + 1 : 0} – {Math.min(page * size, total)} / {num(total)}
            </span>
            <select aria-label="Số dòng mỗi trang" value={size} onChange={(e) => resize(+e.target.value)}>
                {[8, 10, 20, 50, 100].map((n) => (
                    <option value={n} key={n}>
                        {n} / trang
                    </option>
                ))}
            </select>
            <button aria-label="Trang trước" disabled={page <= 1} onClick={() => change(page - 1)}>
                <ChevronLeft size={16} />
            </button>
            {Array.from(
                { length: Math.min(5, max) },
                (_, i) => Math.min(Math.max(1, max - 4), Math.max(1, page - 2)) + i
            ).map((n) => (
                <button
                    className="pageNum"
                    key={n}
                    aria-current={page === n ? 'page' : undefined}
                    onClick={() => change(n)}
                >
                    {n}
                </button>
            ))}
            <b className="pageTotal">
                {page} / {max}
            </b>
            <button aria-label="Trang sau" disabled={page >= max} onClick={() => change(page + 1)}>
                <ChevronRight size={16} />
            </button>
        </div>
    )
}
export function Modal({
    title,
    close,
    children,
    busy = false,
}: {
    title: string
    close: () => void
    children: ReactNode
    busy?: boolean
}) {
    const ref = useRef<HTMLDialogElement>(null)
    useEffect(() => {
        const node = ref.current!
        node.showModal()
        return () => node.close()
    }, [])
    return (
        <dialog
            className="box modal"
            aria-label={title}
            ref={ref}
            onCancel={(e) => {
                e.preventDefault()
                if (!busy) close()
            }}
        >
            <div className="head">
                <h2>{title}</h2>
                <button aria-label="Đóng" disabled={busy} onClick={close}>
                    <X size={18} />
                </button>
            </div>
            {children}
        </dialog>
    )
}
export function Ring({
    items,
    label,
    format = num,
}: {
    items: [string, number][]
    label: string
    format?: (n: number) => string
}) {
    const total = items.reduce((s, i) => s + i[1], 0)
    const colors = [
        '#007aff',
        '#56b4ff',
        '#f8b739',
        '#9960ee',
        '#94a3b8',
        '#13b58e',
        '#ff8653',
        '#5060b8',
        '#c74499',
        '#33476e',
    ]
    const stops = items.map(([, v], i) => {
        const before = items.slice(0, i).reduce((s, x) => s + x[1], 0)
        return colors[i] + ' ' + (before / total) * 100 + '% ' + ((before + v) / total) * 100 + '%'
    })
    return (
        <div className="ringRow">
            <div className="ring" style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : '#e5edf8' }}>
                <div>
                    <strong>{format(total)}</strong>
                    <small>{label}</small>
                </div>
            </div>
            <div className="legend">
                {items.map(([name, v], i) => (
                    <div key={name}>
                        <i style={{ background: colors[i] }} />
                        {name}
                        <b>{format(v)}</b>
                        <small>{total ? num(Math.round((v * 1000) / total) / 10) + '%' : '—'}</small>
                    </div>
                ))}
            </div>
        </div>
    )
}
const clock = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

function TimeAxis({ start, end }: { start: number; end: number }) {
    const axis = useRef<HTMLDivElement>(null)
    const [width, resize] = useState(280)
    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
        observer.observe(axis.current!)
        return () => observer.disconnect()
    }, [])
    const span = end - start
    const intervals = Math.max(2, Math.min(7, Math.floor(width / 62)))
    const step = ([1, 2, 3, 5, 10, 15, 20, 30, 60, 120, 180, 240, 360, 720]
        .find(minutes => minutes * 60000 * intervals >= span) ?? 1440) * 60000
    const ticks = []
    // Anchor to whole minutes in the centre's UTC+7 time zone.
    const offset = 7 * 3600000
    for (let at = Math.ceil((start + offset) / step) * step - offset; at <= end; at += step) {
        ticks.push(at)
    }
    if (!ticks.length) ticks.push(end)
    return (
        <div className="timeAxis" ref={axis} aria-hidden="true">
            {ticks.map(at => (
                <span key={at} style={{ left: span ? (at - start) / span * 100 + '%' : 0 }}>{clock.format(at)}</span>
            ))}
        </div>
    )
}

export function Chart({ points, unit, zoom = false, times }: { points: [string, number][]; unit: string; zoom?: boolean; times?: number[] }) {
    const [index, setIndex] = useState<number>()
    const id = unit.replace(/[^a-z]/gi, '') || 'metric'
    if (!points.length) return <div className="empty">Chưa có mẫu trong khoảng này</div>
    const values = points.map((p) => p[1])
    const low = zoom ? Math.max(0, Math.floor(Math.min(...values) * 10 - 1) / 10) : 0
    const max = zoom
        ? Math.ceil((Math.max(...values) - low) * 10) / 10
        : Math.max(4, Math.ceil(Math.max(...values) / 4) * 4)
    const span = times ? times[times.length - 1] - times[0] : 0
    const x = (i: number) => 50 + 620 * (times && span > 0
        ? (times[i] - times[0]) / span
        : i / Math.max(points.length - 1, 1))
    const y = (v: number) => 171 - ((v - low) / max) * 146
    const line = points
        .map((p, i) => {
            if (!i) return 'M' + x(i) + ' ' + y(p[1])
            const middle = (x(i - 1) + x(i)) / 2
            return 'C' + middle + ' ' + y(points[i - 1][1]) + ' ' + middle + ' ' + y(p[1]) + ' ' + x(i) + ' ' + y(p[1])
        })
        .join(' ')
    const current = Math.min(index ?? points.length - 1, points.length - 1)
    return (
        <div
            className="chart"
            tabIndex={0}
            role="group"
            aria-label={'Biểu đồ ' + unit + '. Dùng phím trái hoặc phải để đọc.'}
            onKeyDown={(e) => {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                    e.preventDefault()
                    setIndex(Math.max(0, Math.min(points.length - 1, current + (e.key === 'ArrowLeft' ? -1 : 1))))
                }
            }}
            onPointerLeave={() => setIndex(undefined)}
            onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                const cursor = (e.clientX - r.left) / r.width * 690
                let nearest = 0
                for (let i = 1; i < points.length; i++) {
                    if (Math.abs(cursor - x(i)) < Math.abs(cursor - x(nearest))) nearest = i
                }
                setIndex(nearest)
            }}
        >
            {times && <TimeAxis start={times[0]} end={times[times.length - 1]} />}
            <output>
                {points[current][0]} · {num(points[current][1])} {unit}
            </output>
            <svg viewBox="0 0 690 205" preserveAspectRatio="none" aria-hidden="true">
                <defs>
                    <linearGradient id={id} x2="0" y2="1">
                        <stop stopColor="#248dff" stopOpacity=".46" />
                        <stop offset="1" stopColor="#d3eeff" stopOpacity=".14" />
                    </linearGradient>
                </defs>
                {[0, 1, 2, 3, 4].map((i) => (
                    <g key={i}>
                        <path d={'M50 ' + y(low + (i * max) / 4) + 'h620'} stroke="#dae5f5" />
                        <text x={42} y={y(low + (i * max) / 4) + 4} textAnchor="end">
                            {num(low + (i * max) / 4)}
                        </text>
                    </g>
                ))}
                <path d={line + ' L' + x(points.length - 1) + ' 171 H50 Z'} fill={'url(#' + id + ')'} />
                <path
                    d={line}
                    fill="none"
                    stroke="#1769fa"
                    vectorEffect="non-scaling-stroke"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                />
                {points.map(
                    ([t, v], i) =>
                        i % Math.ceil(points.length / 7) === 0 && (
                            <g key={i}>
                                {!times && <text x={x(i)} y={195} textAnchor={i === points.length - 1 ? 'end' : 'middle'}>
                                    {t}
                                </text>}
                                <circle cx={x(i)} cy={y(v)} r={3.5} fill="#1769fa" stroke="white" />
                            </g>
                        )
                )}
                <line x1={x(current)} x2={x(current)} y1={25} y2={171} stroke="#649cef" strokeDasharray="3 4" />
                <circle
                    cx={x(current)}
                    cy={y(points[current][1])}
                    r={6}
                    fill="#0766fb"
                    stroke="white"
                    strokeWidth="2"
                />
            </svg>
        </div>
    )
}
