import { shortClassName } from '../../../../lib/text'
import { RetryButton } from '../../../../components/RetryButton'
import { useEffect, useState } from 'react'
import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { monthlyAttendance } from '../services/teacherTuitionService'
import { period, money, type Balance } from '../finance'
import s from '../teacherFinanceClasses'

type Props = {
    rows: Balance[]
    trend: { key: string; paid: number }[] | null
    month: string
    showTrend: boolean
    setShowTrend: (value: boolean) => void
    setMonth: (month: string) => void
    switchTab: (tab: number, group?: string) => void
    setStatus: (value: string) => void
}

function AttendanceChart({ month, switchTab }: Pick<Props, 'month' | 'switchTab'>) {
    const [rows, setRows] = useState<Awaited<ReturnType<typeof monthlyAttendance>> | null>()
    const [retry, setRetry] = useState(0)
    const revision = useLiveRevision(true, 'reports', 'classes', 'schedule', 'roster')
    useEffect(() => {
        const controller = new AbortController()
        monthlyAttendance(month, controller.signal).then(data => {
            if (!controller.signal.aborted) setRows(data)
        }).catch(() => { if (!controller.signal.aborted) setRows(null) })
        return () => controller.abort()
    }, [month, retry, revision])
    if (rows === null) return <p role="alert">Không tải được chuyên cần. <RetryButton onClick={() => setRetry(n => n + 1)} /></p>
    if (!rows) return <p role="status">Đang tải chuyên cần…</p>
    if (!rows.length) return <p>Chưa có dữ liệu chuyên cần trong tháng này.</p>
    return <div className={`${s.bars} ${s.attendance}`}>
        {rows.map(row => (
            <button key={row.class_id} data-grade={row.grade} onClick={() => switchTab(1, row.class_name)}
                title={`${row.class_name} · ${row.present} có mặt, ${row.absent} vắng · Xem học phí`}>
                <i style={{ height: row.rate + '%' }}><strong>{row.rate.toFixed(1).replace('.', ',')}%</strong></i>
                <span>{shortClassName(row.class_name)}</span>
            </button>
        ))}
    </div>
}

export function TeacherFinanceCharts({
    rows, trend, month, showTrend, setShowTrend, setMonth, switchTab, setStatus,
}: Props) {
    const parts = [
        { label: 'Đã đóng đủ', count: rows.filter(r => r.expected > 0 && !r.missing && r.paid >= r.expected).length, color: '#1757b4' },
        { label: 'Đóng một phần', count: rows.filter(r => r.status === 'Đóng một phần').length, color: '#eaa12d' },
        { label: 'Chưa đóng', count: rows.filter(r => r.status === 'Chưa đóng').length, color: '#dc6175' },
    ]
    const billed = parts.reduce((n, part) => n + part.count, 0)
    const ratio = (count: number) => billed ? (100 * count) / billed : 0
    const pct = (n: number) => n.toFixed(1).replace('.', ',') + '%'
    const paidEnd = ratio(parts[0].count)
    const partialEnd = paidEnd + ratio(parts[1].count)
    const scale = Math.max(1, ...(trend ?? []).map((item) => Math.abs(item.paid)))

    return (
        <div className={s.charts}>
            <section className={s.card}>
                <h2>
                    {showTrend ? 'Thực thu theo tháng (triệu đồng)' : 'Chuyên cần tháng ' + period(month)}
                    <button className={s.toggle} onClick={() => setShowTrend(!showTrend)}>
                        {showTrend ? 'Xem chuyên cần' : 'Xem doanh thu'}
                    </button>
                </h2>
                <div className={s.chartArea}>
                    {showTrend && !trend ? <p role="alert">Không tải được doanh thu. Hãy mở lại biểu đồ để thử lại.</p>
                        : showTrend && !trend?.length ? <p role="status">Đang tải doanh thu…</p> : showTrend ? (
                        <div className={s.bars}>
                            {trend?.map((item) => (
                                <button
                                    key={item.key}
                                    title={period(item.key) + ' · ' + money(item.paid)}
                                    aria-pressed={item.key === month}
                                    onClick={() => setMonth(item.key)}
                                >
                                    <i style={{ height: (Math.abs(item.paid) / scale) * 100 + '%', background: item.paid < 0 ? '#b94040' : undefined }}>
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
                        <AttendanceChart key={month} month={month} switchTab={switchTab} />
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
                            background: !billed ? '#eaf1fb' : `conic-gradient(${parts[0].color} 0 ${paidEnd}%,${parts[1].color} ${paidEnd}% ${partialEnd}%,${parts[2].color} ${partialEnd}% 100%)`,
                        }}
                    >
                        <div>
                            <strong>{billed}</strong>học sinh
                        </div>
                    </div>
                    <div className={s.legend}>
                        {parts.map((part) => (
                            <button
                                key={part.label}
                                onClick={() => {
                                    switchTab(1)
                                    setStatus(part.label === 'Đã đóng đủ' ? 'Đã đóng đủ hoặc thừa' : part.label)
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
