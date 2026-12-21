import { type totals, period, money, type Balance, type summary } from '../finance'
import s from '../TeacherFinance.module.css'

type Props = {
    rows: Balance[]
    total: ReturnType<typeof totals>
    byClass: ReturnType<typeof summary>
    trend: { key: string; paid: number }[]
    month: string
    showTrend: boolean
    setShowTrend: (value: boolean) => void
    setMonth: (month: string) => void
    switchTab: (tab: number, group?: string) => void
    setStatus: (value: string) => void
}

export function TeacherFinanceCharts({
    rows, total, byClass, trend, month, showTrend, setShowTrend, setMonth, switchTab, setStatus,
}: Props) {
    const parts = [
        { label: 'Đã đóng đủ', count: total.count - total.unpaid, color: '#1757b4' },
        { label: 'Đóng một phần', count: rows.filter((r) => r.paid && r.due).length, color: '#eaa12d' },
        { label: 'Chưa đóng', count: rows.filter((r) => !r.paid).length, color: '#dc6175' },
    ]
    const ratio = (count: number) => total.count ? (100 * count) / total.count : 0
    const pct = (n: number) => n.toFixed(1).replace('.', ',') + '%'
    const paidEnd = ratio(parts[0].count)
    const partialEnd = paidEnd + ratio(parts[1].count)
    const scale = Math.max(1, ...trend.map((item) => item.paid))

    return (
        <div className={s.charts}>
            <section className={s.card}>
                <h2>
                    {showTrend ? 'Doanh thu theo kỳ (triệu đồng)' : 'Tỷ lệ chuyên cần theo lớp'}
                    <button className={s.toggle} onClick={() => setShowTrend(!showTrend)}>
                        {showTrend ? 'Xem chuyên cần' : 'Xem doanh thu'}
                    </button>
                </h2>
                <div className={s.chartArea}>
                    {showTrend && !trend.length ? <p>Chưa có dữ liệu doanh thu.</p> : showTrend ? (
                        <div className={s.bars}>
                            {trend.map((item) => (
                                <button
                                    key={item.key}
                                    title={period(item.key) + ' · ' + money(item.paid)}
                                    aria-pressed={item.key === month}
                                    onClick={() => setMonth(item.key)}
                                >
                                    <i style={{ height: (item.paid / scale) * 100 + '%' }}>
                                        <strong>
                                            {(item.paid / 1000000).toLocaleString('vi-VN', {
                                                maximumFractionDigits: 1,
                                            })}
                                        </strong>
                                    </i>
                                    <span>{period(item.key)}</span>
                                </button>
                            ))}
                        </div>
                    ) : (
                        <div className={`${s.bars} ${s.attendance}`}>
                            {byClass.filter(r => r.attendance !== null).map((r) => (
                                <button
                                    key={r.group}
                                    data-grade={r.group.slice(0, 2)}
                                    onClick={() => switchTab(1, r.group)}
                                    title={'Xem học phí lớp ' + r.group}
                                >
                                    <i style={{ height: (r.attendance ?? 0) + '%' }}>
                                        <strong>{pct(r.attendance ?? 0)}</strong>
                                    </i>
                                    <span>{r.group}</span>
                                </button>
                            ))}
                            {!byClass.some(r => r.attendance !== null) && <p>Chưa có dữ liệu chuyên cần.</p>}
                        </div>
                    )}
                </div>
            </section>
            <section className={s.card}>
                <h2>
                    Tỷ lệ đóng học phí <small>Tháng {period(month)}</small>
                </h2>
                <div className={s.payment}>
                    <div
                        className={s.ring}
                        style={{
                            background: `conic-gradient(${parts[0].color} 0 ${paidEnd}%,${parts[1].color} ${paidEnd}% ${partialEnd}%,${parts[2].color} ${partialEnd}% 100%)`,
                        }}
                    >
                        <div>
                            <strong>{total.count}</strong>học sinh
                        </div>
                    </div>
                    <div className={s.legend}>
                        {parts.map((part) => (
                            <button
                                key={part.label}
                                onClick={() => {
                                    switchTab(1)
                                    setStatus(part.label)
                                }}
                            >
                                <i style={{ background: part.color }} />
                                <span>
                                    {part.label} ({part.count})
                                </span>
                                <b>{pct(ratio(part.count))}</b>
                            </button>
                        ))}
                    </div>
                </div>
            </section>
        </div>
    )
}
