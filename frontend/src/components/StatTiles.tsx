import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

const grid = [
    '[--metric-unit:clamp(.88px,100vw_/_1672,1px)] col-[1_/_-1] grid gap-[calc(16_*_var(--metric-unit))]',
    '[@container(max-width:33rem)]:gap-2',
].join(' ')
const tile = [
    'flex items-center gap-[calc(17_*_var(--metric-unit))] min-w-0 min-h-[calc(94_*_var(--metric-unit))]',
    '[padding:.55rem_calc(21_*_var(--metric-unit))] rounded-[var(--dashboard-card-radius)]',
    '[border:1px_solid_var(--dashboard-card-line)] [background:linear-gradient(120deg,var(--stat-accent),white_115%)]',
    'text-[#10274d] [box-shadow:var(--dashboard-card-shadow)]',
    '[&[data-tone=blue]]:[--stat-accent:#e5efff] [&[data-tone=blue]]:[--stat-ink:#1558c3]',
    '[&[data-tone=green]]:[--stat-accent:#e3f7f0] [&[data-tone=green]]:[--stat-ink:#118457]',
    '[&[data-tone=violet]]:[--stat-accent:#efeaff] [&[data-tone=violet]]:[--stat-ink:#7144b8]',
    '[&[data-tone=amber]]:[--stat-accent:#fff4dc] [&[data-tone=amber]]:[--stat-ink:#b67700]',
    '[@container(max-width:64rem)]:gap-[calc(10_*_var(--metric-unit))]',
    '[@container(max-width:64rem)]:px-[calc(13_*_var(--metric-unit))]',
    '[@container(max-width:33rem)]:gap-[.42rem] [@container(max-width:33rem)]:p-[.55rem]',
    '[@container(max-width:33rem)]:rounded-[.9rem]',
].join(' ')
const tileIcon = [
    'grid flex-none place-items-center w-[calc(58_*_var(--metric-unit))] aspect-square',
    'rounded-[calc(15_*_var(--metric-unit))] [background:var(--stat-accent)] text-[color:var(--stat-ink)]',
    '[&_svg]:w-[55%] [&_svg]:h-[55%]',
    '[@container(max-width:64rem)]:w-[calc(42_*_var(--metric-unit))]',
    '[@container(max-width:33rem)]:w-[1.65rem] [@container(max-width:33rem)]:rounded-[.45rem]',
].join(' ')
const tileText = [
    'min-w-0',
    '[&>span]:block [&>span]:text-[.89rem] [&>span]:font-extrabold [&>span]:leading-[1.28] [&>span]:tracking-[-.05em]',
    '[&>strong]:block [&>strong]:mt-[calc(3_*_var(--metric-unit))] [&>strong]:text-[clamp(1.28rem,1.03rem_+_.75vw,1.72rem)]',
    '[&>strong]:font-extrabold [&>strong]:leading-[1.16] [&>strong]:tracking-[-.06em]',
    '[@container(max-width:33rem)]:[&>span]:text-[.775rem]',
    '[@container(max-width:33rem)]:[&>strong]:text-[clamp(1rem,4.5cqw,1.28rem)]',
].join(' ')

export type StatTile = { label: string; value: ReactNode; Icon: LucideIcon; tone: 'blue' | 'green' | 'violet' | 'amber' }

/** Hàng thẻ số liệu nền màu nhạt. Đặt trong khung có container inline-size. */
export function StatTiles({ label, tiles }: { label: string; tiles: StatTile[] }) {
    const three = tiles.length === 3
    return (
        <section aria-label={label} className={`${grid} ${three ? 'grid-cols-3' : 'grid-cols-4 [@container(max-width:49rem)]:grid-cols-2'}`}>
            {tiles.map(({ label, value, Icon, tone }) => (
                <div key={label} data-tone={tone} className={`${tile} ${three ? '[@container(max-width:33rem)]:flex-col [@container(max-width:33rem)]:items-start' : ''}`}>
                    <span className={tileIcon}><Icon aria-hidden="true" strokeWidth={1.8} /></span>
                    <div className={tileText}>
                        <span>{label}</span>
                        <strong>{value}</strong>
                    </div>
                </div>
            ))}
        </section>
    )
}
