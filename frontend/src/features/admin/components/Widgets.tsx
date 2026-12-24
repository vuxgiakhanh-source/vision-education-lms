import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, X, type LucideIcon } from 'lucide-react'

// Lớp Tailwind dùng chung cho khu quản trị.
export const tones = {
    blue: '[--tone:#0456ca] [--tint:#e3f0ff]',
    purple: '[--tone:#6941d5] [--tint:#efeaff]',
    orange: '[--tone:#aa5300] [--tint:#fff2dc]',
    green: '[--tone:#04744c] [--tint:#dff8ed]',
    red: '[--tone:#bd183b] [--tint:#ffe7ec]',
} as const
export type Tone = keyof typeof tones
export const box =
    'rounded-[17px] [border:1px_solid_#dfe8f5] [background:linear-gradient(135deg,#fff,#fbfcff)] [box-shadow:0_4px_10px_#294a9110,0_1px_2px_#243b6a12]'
export const pad = 'min-[721px]:[padding:11px_17px] max-[720.98px]:p-[13px]'
export const panel = box + ' ' + pad
export const empty = 'grid place-items-center [padding:28px_8px] text-[color:var(--muted)]'
// Nút phụ trong thanh công cụ, phân trang, hành động và thông báo.
export const button =
    'inline-flex min-h-[40px] items-center justify-center gap-[7px] rounded-[10px] [padding:9px_13px] text-[13px] font-[700]'
export const secondary = '[border:1px_solid_#bdd5fe] [background:#f5faff] text-[#1255cc]'
export const primary =
    '[border-color:#1264e7] [background:linear-gradient(#2179fc,#095ae1)] [box-shadow:0_2px_7px_#1757db23] text-white'
export const feedback =
    'sticky top-[8px] z-[3] flex flex-wrap items-center justify-between gap-[8px] rounded-[10px] [background:#e1eeff] p-[12px]'
export const opLine =
    'flex flex-wrap items-center justify-between gap-[8px] [padding:9px_0] [border-bottom:1px_solid_#e6edf7] text-[13px]'
export const lineRow = 'flex items-center justify-between gap-[12px] [border-bottom:1px_solid_#e7edf7] text-[14px] last:[border-bottom:0]'
export const avatar =
    'grid flex-none place-items-center rounded-[50%] font-[800] [background:linear-gradient(135deg,#e6f2ff,#d1e2ff)] text-[#1050c5]'
// Bảng trong khung chia đôi (Tài khoản, Nhật ký) và khung chi tiết bên phải.
export const splitTable =
    '[&_th:first-child]:[border-radius:9px_0_0_9px] [&_tr[aria-selected=true]_td:first-child]:[border-radius:9px_0_0_9px] ' +
    '[&_th:last-child]:[border-radius:0_9px_9px_0] [&_tr[aria-selected=true]_td:last-child]:[border-radius:0_9px_9px_0] ' +
    'max-[1500.98px]:[&_:is(td,th)]:text-[12px] min-[1501px]:[&_:is(td,th)]:[padding:5px_7px]! ' +
    'min-[721px]:max-[1500.98px]:[&_:is(td,th)]:[padding:5px_4px]! max-[720.98px]:[&_:is(td,th)]:[padding:5px_3px]! ' +
    'max-[720.98px]:[&_td:nth-child(2)]:min-w-0!'
export const cellButton = 'p-[4px] align-middle text-[#075de3]'
export const tableChip = {
    pad: 'min-[721px]:[padding:2px_10px] max-[720.98px]:[padding:3px_5px]',
    size: 'min-[721px]:text-[12px] max-[720.98px]:text-[11px]',
}
const detailsSurface = '[border:1px_solid_#dfe8f5] [background:linear-gradient(135deg,#fff,#fbfcff)] ' + pad
export const details = {
    closed: box + ' ' + pad + ' max-[1260.98px]:hidden',
    opened:
        detailsSurface +
        ' min-[1261px]:rounded-[17px] min-[1261px]:[box-shadow:0_4px_10px_#294a9110,0_1px_2px_#243b6a12] max-[1260.98px]:fixed max-[1260.98px]:[inset:0_0_0_auto] max-[1260.98px]:z-[20] max-[1260.98px]:block max-[1260.98px]:w-[min(410px,100vw)] max-[1260.98px]:overflow-auto max-[1260.98px]:[border-radius:14px_0_0_14px] max-[1260.98px]:[box-shadow:0_0_0_100vw_#10295155] max-[720.98px]:max-w-[100vw]',
}
export const closeDetail = 'min-[1261px]:hidden max-[1260.98px]:block max-[1260.98px]:p-[8px]'
export const detailLine = lineRow + ' [padding:7px_0]'
export const detailIcon = 'w-[17px] text-[#285889]'
export const detailValue = 'ml-auto max-w-[65%] text-right wrap-anywhere'
const dot = "gap-[6px] before:inline-block before:h-[8px] before:w-[8px] before:rounded-[50%] before:[background:currentcolor] before:content-['']"
export function chip(
    tone: Tone | '' = '',
    { pad = '[padding:2px_10px]', size = 'text-[12px]', dot: mark = 'show', extra = '' } = {}
) {
    const t = tone || 'blue'
    return (
        'inline-flex items-center whitespace-nowrap rounded-[18px] font-[600] [background:var(--tint)] text-[color:var(--tone)] ' +
        tones[t] +
        ' ' +
        pad +
        ' ' +
        size +
        (t === 'green' || t === 'red' ? ' ' + dot + (mark === 'hide' ? ' before:hidden!' : '') : '') +
        (extra ? ' ' + extra : '')
    )
}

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
export function Load({ error, className = '' }: { error?: string; className?: string }) {
    return (
        <div
            className={
                box +
                ' grid place-items-center text-[color:var(--muted)] min-[721px]:[padding:28px_8px] max-[720.98px]:p-[13px] ' +
                className
            }
            role={error ? 'alert' : 'status'}
        >
            {error || 'Đang tải dữ liệu…'}
        </div>
    )
}
const heads = {
    base: 'gap-[9px]',
    detail: 'gap-[9px] pb-[13px] [border-bottom:1px_solid_var(--line)]',
    ops: 'gap-[6px]',
    config: 'gap-[9px]',
}
export function Title({
    icon: Icon,
    children,
    extra,
    variant = 'base',
    iconClass,
}: {
    icon: LucideIcon
    children: ReactNode
    extra?: ReactNode
    variant?: keyof typeof heads
    iconClass?: string
}) {
    return (
        <div className={'mb-[7px] flex flex-wrap items-center justify-between ' + heads[variant]}>
            <h2 className={variant === 'config' ? 'text-[17px]! tracking-[-0.035em]!' : 'tracking-[-0.035em]!'}>
                <Icon size={20} className={iconClass} />
                {children}
            </h2>
            {extra}
        </div>
    )
}
function Spark({ values, className }: { values: number[]; className: string }) {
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
        <svg className={className} aria-hidden="true" viewBox="0 0 64 32" preserveAspectRatio="none">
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
const statBase =
    'relative min-h-[100px] rounded-[17px] [align-items:start] [border:1px_solid_#dfe7f8] [box-shadow:0_4px_10px_#294a9110,0_1px_2px_#243b6a12] max-[720.98px]:block'
const statPressed =
    'text-left tracking-[inherit] hover:[filter:none]! [&:hover:not([aria-pressed=true])]:[border-color:#8ab6ff] aria-pressed:[border-color:#5598ff] aria-pressed:[background:linear-gradient(125deg,#fff,#eaf3ff)] aria-pressed:[box-shadow:0_3px_10px_#1466fc1a]'
const plain = '[background:linear-gradient(125deg,#ffffff,#f7f9ff)]'
const tinted = '[background:linear-gradient(120deg,white_5%,color-mix(in_srgb,var(--tint)_60%,white))]'
const symbolBase =
    'flex-none place-items-center text-[16px] font-[800] min-[386px]:grid max-[385.98px]:hidden max-[720.98px]:float-left max-[720.98px]:mr-[5px]'
const symbolTinted =
    symbolBase +
    ' rounded-[13px] text-[color:var(--tone)] min-[1451px]:h-[38px] min-[1451px]:w-[38px] min-[1451px]:p-[7px] min-[1451px]:[background:var(--tint)] max-[1450.98px]:p-0 max-[1450.98px]:[background:none] min-[651px]:max-[1450.98px]:h-[26px] min-[651px]:max-[1450.98px]:w-[23px] max-[650.98px]:h-[18px] max-[650.98px]:w-[17px]'
const titleBase = 'font-[750] max-[720.98px]:block'
const valueBase = 'block font-[800] tracking-[-0.045em] leading-[1.2]'
const noteBase = 'leading-[1.2] text-[#29446b]!'
// Thẻ chỉ số theo từng nhóm: lưới chung, Nhật ký, Người dùng trực tuyến, Sao lưu & vận hành.
const stats = {
    base: {
        root:
            plain +
            ' min-[721px]:flex min-[1451px]:gap-[13px] min-[1451px]:[padding:11px_15px] max-[1450.98px]:gap-[5px] min-[721px]:max-[1450.98px]:[padding:12px_8px] max-[720.98px]:p-[10px]',
        title: 'min-[721px]:text-[length:clamp(12px,0.88vw,15px)] max-[720.98px]:text-[12px]',
        value: 'min-[721px]:text-[26px] min-[721px]:[margin:3px_0] max-[720.98px]:text-[22px] max-[720.98px]:[margin:8px_0_3px]',
        note: '',
    },
    journal: {
        root:
            plain +
            ' min-[1261px]:block min-[721px]:max-[1260.98px]:flex min-[1451px]:gap-[13px] min-[1451px]:[padding:14px_10px] max-[1450.98px]:gap-[5px] min-[721px]:max-[1450.98px]:[padding:12px_8px] max-[720.98px]:p-[10px]',
        title: 'min-[1261px]:text-[13px] min-[721px]:max-[1260.98px]:text-[length:clamp(12px,0.88vw,15px)] max-[720.98px]:text-[12px]',
        value: 'min-[1261px]:text-[22px] min-[1261px]:[margin:13px_0_3px] min-[721px]:max-[1260.98px]:text-[26px] min-[721px]:max-[1260.98px]:[margin:3px_0] max-[720.98px]:text-[22px] max-[720.98px]:[margin:8px_0_3px]',
        note: '',
    },
    live: {
        root:
            tinted +
            ' min-[721px]:flex min-[1451px]:gap-[10px] min-[1451px]:[padding:14px_12px] max-[1450.98px]:gap-[6px] max-[1450.98px]:p-[10px]',
        title: 'whitespace-normal min-[721px]:text-[length:clamp(12px,0.88vw,15px)] max-[720.98px]:text-[12px]',
        value: 'text-[length:clamp(19px,1.6vw,26px)] min-[721px]:[margin:3px_0] max-[720.98px]:[margin:8px_0_3px]',
        note: 'whitespace-normal',
    },
    ops: {
        root: tinted + ' gap-[8px] min-[721px]:flex min-[1451px]:[padding:14px_12px] max-[1450.98px]:p-[10px]',
        title: 'whitespace-normal text-[13px] tracking-[-0.04em]',
        value: '[margin:11px_0_3px] min-[651px]:text-[length:clamp(19px,1.6vw,26px)] max-[650.98px]:clear-both max-[650.98px]:text-[19px]',
        note: 'whitespace-normal hidden!',
    },
    first: {
        root: tinted + ' gap-[8px] min-[721px]:flex min-[1451px]:[padding:14px_12px] max-[1450.98px]:p-[10px]',
        title: 'whitespace-normal text-[13px] tracking-[-0.04em]',
        value: '[margin:1px_0] min-[651px]:text-[18px] max-[650.98px]:clear-both max-[650.98px]:text-[15px]',
        note: 'whitespace-normal',
    },
}
export function Stat({
    icon: Icon,
    title,
    value,
    note,
    trend = [],
    color = 'blue',
    action,
    kind = 'base',
    wide = false,
}: {
    icon: LucideIcon
    title: string
    value: ReactNode
    note: ReactNode
    trend?: number[]
    color?: Tone
    action?: { pressed: boolean; select: () => void }
    kind?: keyof typeof stats
    /** Thẻ cuối của lưới năm thẻ: trên điện thoại chiếm cả hàng. */
    wide?: boolean
}) {
    const k = stats[kind]
    const tinted = kind === 'live' || kind === 'ops' || kind === 'first'
    const className =
        statBase +
        ' ' +
        tones[color] +
        ' ' +
        k.root +
        (action ? ' ' + statPressed : '') +
        (wide ? ' max-[720.98px]:col-span-full max-[720.98px]:min-h-[85px]' : '')
    const content = (
        <>
            <span
                className={
                    tinted
                        ? symbolTinted
                        : symbolBase +
                          ' rounded-[12px] [background:none] min-[721px]:h-[25px] min-[1451px]:w-[26px] min-[721px]:max-[1450.98px]:w-[22px] max-[720.98px]:h-[18px] max-[720.98px]:w-[16px] ' +
                          (color === 'red' ? 'text-[#ef2525]' : 'text-[color:var(--blue)]') +
                          (kind === 'journal' ? ' min-[1261px]:float-left min-[1261px]:mr-[7px]' : '')
                }
            >
                <Icon size={21} className="h-[24px] min-[1451px]:w-[24px] min-[721px]:max-[1450.98px]:w-[20px] max-[720.98px]:w-[16px]" />
            </span>
            <span className="min-w-0 wrap-anywhere">
                <b className={titleBase + ' ' + k.title}>{title}</b>
                <strong className={valueBase + ' ' + k.value}>{value}</strong>
                <small className={noteBase + (k.note ? ' ' + k.note : '')}>{note}</small>
            </span>
            <Spark
                values={trend}
                className={
                    'absolute h-[30px] min-[721px]:top-[40px] min-[1451px]:right-[12px] min-[1451px]:w-[27%] max-[1450.98px]:right-[7px] min-[721px]:max-[1450.98px]:w-[22%] max-[720.98px]:top-[37px] max-[720.98px]:w-[26%] ' +
                    (wide ? 'max-[720.98px]:max-w-[80px] ' : 'max-[720.98px]:max-w-[32px] ') +
                    (color === 'red' ? 'text-[#dd1427]' : 'text-[color:var(--blue)]')
                }
            />
        </>
    )
    if (!action) return <div className={className}>{content}</div>
    return (
        <button type="button" className={className} aria-pressed={action.pressed} onClick={action.select}>
            {content}
        </button>
    )
}
const periodButton =
    'rounded-[20px] [border:1px_solid_#dce6f7] text-[12px] font-[650] text-[#405575] aria-pressed:[box-shadow:none]'
const periods = {
    base: {
        root: 'gap-[2px]',
        button:
            periodButton +
            ' min-[721px]:[padding:5px_12px] max-[720.98px]:[padding:6px_9px] aria-pressed:[border-color:#1264e7] aria-pressed:[background:#deedff] aria-pressed:text-[#034ec2]',
    },
    disk: {
        root: 'gap-[2px]',
        button:
            periodButton +
            ' min-w-[78px] py-[3px] px-[12px] max-[720.98px]:px-[9px] aria-pressed:[border-color:#0b2b60] aria-pressed:[background:linear-gradient(110deg,#0d2858,#193484)] aria-pressed:text-white',
    },
    // Bộ lọc mức cảnh báo: chấm màu theo thứ tự Lỗi, Cảnh báo, Ổn định.
    levels: {
        root: 'min-[651px]:gap-[8px] max-[650.98px]:gap-[3px]',
        button:
            periodButton +
            " inline-flex items-center gap-[5px] min-[651px]:[padding:3px_12px] max-[650.98px]:[padding:4px_6px] aria-pressed:[border-color:#1264e7] aria-pressed:[background:#deedff] aria-pressed:text-[#034ec2] not-first:before:h-[10px] not-first:before:w-[10px] not-first:before:rounded-[50%] not-first:before:[box-shadow:inset_0_1px_2px_#fff6] not-first:before:content-[''] nth-2:before:[background:#ff364a] nth-3:before:[background:#ffb61e] nth-4:before:[background:#10b262]",
    },
}
export function Period({
    values,
    selected,
    onChange,
    variant = 'base',
}: {
    values: Record<string, string>
    selected: string
    onChange: (v: string) => void
    variant?: keyof typeof periods
}) {
    return (
        <div
            className={
                'flex w-[max-content] max-w-full flex-wrap items-center rounded-[11px] [border:none] [background:none] p-0 ' +
                periods[variant].root
            }
        >
            {Object.entries(values).map(([v, name]) => (
                <button key={v} className={periods[variant].button} aria-pressed={selected === v} onClick={() => onChange(v)}>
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
        <div className="mt-[18px] flex flex-wrap items-center justify-end min-[721px]:gap-[9px] max-[720.98px]:gap-[6px] max-[720.98px]:text-[12px]">
            <span className="mr-auto">
                {total ? (page - 1) * size + 1 : 0} – {Math.min(page * size, total)} / {num(total)}
            </span>
            <select className="w-auto! max-w-[180px]!" aria-label="Số dòng mỗi trang" value={size} onChange={(e) => resize(+e.target.value)}>
                {[8, 10, 20, 50, 100].map((n) => (
                    <option value={n} key={n}>
                        {n} / trang
                    </option>
                ))}
            </select>
            <button className={pageButton} aria-label="Trang trước" disabled={page <= 1} onClick={() => change(page - 1)}>
                <ChevronLeft size={16} />
            </button>
            {Array.from(
                { length: Math.min(5, max) },
                (_, i) => Math.min(Math.max(1, max - 4), Math.max(1, page - 2)) + i
            ).map((n) => (
                <button
                    className={
                        pageButton +
                        ' max-[720.98px]:hidden aria-[current=page]:[background:#0562ec] aria-[current=page]:text-white'
                    }
                    key={n}
                    aria-current={page === n ? 'page' : undefined}
                    onClick={() => change(n)}
                >
                    {n}
                </button>
            ))}
            <b className="hidden max-[720.98px]:inline">
                {page} / {max}
            </b>
            <button className={pageButton} aria-label="Trang sau" disabled={page >= max} onClick={() => change(page + 1)}>
                <ChevronRight size={16} />
            </button>
        </div>
    )
}
const pageButton =
    'inline-flex min-h-[33px] items-center justify-center gap-[7px] rounded-[10px] [padding:4px_9px] text-[13px] font-[700] ' + secondary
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
            className={panel + ' m-auto max-h-[90dvh] w-[min(430px,94vw)] text-[color:var(--ink)] backdrop:[background:#0e24476b]'}
            aria-label={title}
            ref={ref}
            onCancel={(e) => {
                e.preventDefault()
                if (!busy) close()
            }}
        >
            <div className="mb-[7px] flex flex-wrap items-center justify-between gap-[9px]">
                <h2 className="tracking-[-0.035em]!">{title}</h2>
                <button aria-label="Đóng" disabled={busy} onClick={close}>
                    <X size={18} />
                </button>
            </div>
            {children}
        </dialog>
    )
}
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
