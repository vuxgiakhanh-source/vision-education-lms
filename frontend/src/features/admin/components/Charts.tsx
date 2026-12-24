import { useEffect, useRef, useState } from 'react'
import { empty, num } from './Widgets'

// Biểu đồ vòng và biểu đồ đường của khu quản trị.
const rings = {
    base: { row: '', ring: 'w-[30%] max-w-[120px] p-[4%]', value: 'text-[length:clamp(16px,1.23vw,23px)]', legend: 'min-w-[168px]!', item: '[margin:4px_0] text-[13px] max-[1450.98px]:text-[12px]', dot: 'h-[10px] w-[10px]', b: '', pct: 'w-[45px]' },
    monitor: { row: '[margin:20px_auto]', ring: 'w-[42%] max-w-[165px] p-[4%]', value: 'text-[length:clamp(16px,1.23vw,23px)]', legend: 'min-w-[168px]!', item: '[margin:4px_0] text-[13px] max-[1450.98px]:text-[12px]', dot: 'h-[10px] w-[10px]', b: '', pct: 'w-[45px]' },
    disk: { row: '', ring: 'w-[150px] max-w-full p-[20px]', value: 'text-[16px]', legend: 'min-w-[min(100%,265px)]!', item: '[margin:1px_0] text-[12px] leading-[17px]', dot: 'h-[11px] w-[11px]', b: 'whitespace-nowrap', pct: 'w-[48px]' },
}
export function Ring({
    items,
    label,
    format = num,
    variant = 'base',
}: {
    items: [string, number][]
    label: string
    format?: (n: number) => string
    variant?: keyof typeof rings
}) {
    const v = rings[variant]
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
        <div className={'flex min-h-[116px] flex-wrap items-center justify-center gap-[13px] ' + v.row}>
            <div
                className={
                    'aspect-square min-w-[106px]! flex-none rounded-[50%] [border:0] [box-shadow:none] [outline:none] ' + v.ring
                }
                style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : '#e5edf8' }}>
                <div className="grid h-full place-content-center rounded-[50%] [background:#ffffff] text-center">
                    <strong className={'m-0 block font-[800] tracking-[-0.045em] leading-[1.2] wrap-anywhere ' + v.value}>
                        {format(total)}
                    </strong>
                    <small>{label}</small>
                </div>
            </div>
            <div className={'flex-1 ' + v.legend}>
                {items.map(([name, n], i) => (
                    <div key={name} className={'flex items-center gap-[6px] ' + v.item}>
                        <i className={'flex-none rounded-[50%] ' + v.dot} style={{ background: colors[i] }} />
                        {name}
                        <b className={'ml-auto ' + v.b}>{format(n)}</b>
                        <small className={'m-0! text-right ' + v.pct}>
                            {total ? num(Math.round((n * 1000) / total) / 10) + '%' : '—'}
                        </small>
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
        <div
            className="pointer-events-none absolute [inset:83.42%_2.9%_0_7.25%] text-[12px] font-[600] text-[#344e77] tabular-nums tracking-[0]"
            ref={axis}
            aria-hidden="true"
        >
            {ticks.map(at => (
                <span
                    key={at}
                    className="absolute [transform:translateX(-50%)] pt-[6px] before:absolute before:block before:h-[4px] before:w-[1px] before:[inset:0_50%_auto] before:[background:#9fb9db] before:content-['']"
                    style={{ left: span ? (at - start) / span * 100 + '%' : 0 }}>{clock.format(at)}</span>
            ))}
        </div>
    )
}

const charts = {
    base: 'min-[721px]:h-[clamp(140px,9vw,184px)] max-[720.98px]:h-[144px]',
    monitor: 'h-[150px]',
    disk: "h-[146px] [&_path[fill='none']]:[stroke:#7153ff] [&_circle]:[fill:#7153ff] [&_stop]:[stop-color:#8560ff] [&_g_circle]:hidden",
}
export function Chart({
    points,
    unit,
    zoom = false,
    times,
    variant = 'base',
}: {
    points: [string, number][]
    unit: string
    zoom?: boolean
    times?: number[]
    variant?: keyof typeof charts
}) {
    const [index, setIndex] = useState<number>()
    const id = unit.replace(/[^a-z]/gi, '') || 'metric'
    if (!points.length) return <div className={empty}>Chưa có mẫu trong khoảng này</div>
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
            className="relative mt-[6px] max-[720.98px]:overflow-visible"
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
            <output className="absolute top-0 right-0 z-[1] rounded-[9px] [border:1px_solid_var(--line)] [background:#ffffff] [padding:5px_10px] text-[12px] font-[700] [box-shadow:0_2px_10px_#10367613]">
                {points[current][0]} · {num(points[current][1])} {unit}
            </output>
            <svg
                className={
                    "w-full overflow-visible [fill:#52627a] min-[721px]:text-[12px] max-[720.98px]:text-[20px] max-[720.98px]:[&_g:nth-of-type(even)_text[y='195']]:hidden " +
                    charts[variant]
                }
                viewBox="0 0 690 205"
                preserveAspectRatio="none"
                aria-hidden="true"
            >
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
