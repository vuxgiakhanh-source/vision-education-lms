import { Award, ChartNoAxesColumnIncreasing, SquareCheck, Target, TrendingUp } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { StatTiles, type StatTile } from '../../../../../components/StatTiles'
import { useExamScores } from './useExamScores'
import type { ExamScore } from '../services/studentExamStatisticsService'
import { StudentExamEmptyState } from './StudentExamEmptyState'
import { formatDayMonth } from '../../../../../lib/date'
import layout from './studentExamOverviewClasses'
import styles from './studentExamStatisticsClasses'

type Topic = { name: string; correct: number; total: number }

const number = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const panelHeading = `${layout.heading} text-[1.1rem]! font-[750]! tracking-[-.025em]!`
export function StudentExamStatistics() {
    const [allTopics, setAllTopics] = useState(false)
    const { rows, attempts, graded, average, best, retry, topics: topicRows } = useExamScores(true)
    const grouped = new Map<string, Topic>()
    for (const item of topicRows) {
        const totals = grouped.get(item.name) ?? { name: item.name, correct: 0, total: 0 }
        totals.correct += item.correct
        totals.total += item.total
        grouped.set(item.name, totals)
    }
    const topics = [...grouped.values()].sort((a, b) => a.correct / a.total - b.correct / b.total)
    const displayedTopics = allTopics ? topics : topics.slice(0, 6)
    const outOfTen = (value: number | null) => value === null ? '—' : <>{number.format(value)}<span className="ms-1 text-[.57em] font-bold tracking-normal text-[#465e80]">/ 10</span></>
    const tiles: StatTile[] = [
        { label: 'Số bài thi đã làm', value: Array.isArray(rows) ? attempts.length : '—', Icon: SquareCheck, tone: 'blue' },
        { label: 'Điểm trung bình', value: outOfTen(average), Icon: ChartNoAxesColumnIncreasing, tone: 'green' },
        { label: 'Điểm cao nhất', value: outOfTen(best), Icon: Award, tone: 'amber' },
    ]

    return (
        <section className={styles.statistics} aria-label="Thống kê">
            {rows === null && <p role="status" className={styles.empty}>Đang tải điểm thi…</p>}
            {rows === 'failed' && <div role="alert" className={styles.empty}>
                Chưa tải được điểm thi.
                <button type="button" className={styles.action} onClick={retry}>Thử lại</button>
            </div>}
            <StatTiles label="Kết quả thi" tiles={tiles} />
            <div className={styles.details}>
                <section className={layout.panel} aria-labelledby="exam-trend-title">
                    <div className={styles.detailHeader}>
                        <h2 id="exam-trend-title" className={panelHeading}><TrendingUp aria-hidden="true" />Điểm theo lần thi</h2>
                        {graded.length > 0 && <span className={styles.scale}>Thang điểm 10</span>}
                    </div>
                    {graded.length > 0 ? <ScoreTrend scores={graded.slice(-12)} /> : Array.isArray(rows) &&
                        <StudentExamEmptyState icon={TrendingUp} title="Chưa có điểm thi.">
                            Mỗi lần thi được chấm sẽ thêm một điểm vào biểu đồ.
                        </StudentExamEmptyState>}
                    {graded.length > 12 && <p className={styles.note}>Hiển thị 12 lần thi gần nhất.</p>}
                </section>
                <section className={layout.panel} aria-labelledby="exam-topics-title">
                    <div className={styles.detailHeader}>
                        <h2 id="exam-topics-title" className={panelHeading}><Target aria-hidden="true" />Tỉ lệ trả lời đúng theo chủ đề</h2>
                        {topics.length > 6 && <button type="button" className={styles.topicsAction} aria-expanded={allTopics}
                            aria-controls="student-exam-topics" onClick={() => setAllTopics(!allTopics)}>{allTopics ? 'Thu gọn' : 'Xem tất cả'}</button>}
                    </div>
                    {rows === 'failed' ? <p>Chưa tải được chủ đề.</p>
                        : rows === null ? <p role="status">Đang tải thống kê…</p>
                        : topics.length === 0 && <StudentExamEmptyState icon={Target} title="Chưa có kết quả theo chủ đề.">
                            Kết quả hiện khi cô gắn chủ đề cho câu hỏi và công bố điểm.
                        </StudentExamEmptyState>}
                    {topics.length > 0 && <ul id="student-exam-topics" className={styles.topics}>
                        {displayedTopics.map(({ name, correct, total }) => {
                            const percent = Math.round(100 * correct / total)
                            return <li key={name}>
                                <strong className="font-semibold">{name}</strong><span className={styles.topicCount}>{correct}/{total} câu</span>
                                <span className={styles.topicTrack} data-attention={percent < 60 || undefined} aria-hidden="true">
                                    <span style={{ inlineSize: percent + '%' }} />
                                </span>
                                <strong className="font-bold">{percent}%</strong>
                            </li>
                        })}
                    </ul>}
                </section>
            </div>
        </section>
    )
}

function ScoreTrend({ scores }: { scores: (ExamScore & { value: number })[] }) {
    const id = useId()
    const chart = useRef<HTMLElement>(null)
    const [{ width, height }, setSize] = useState({ width: 650, height: 215 })

    useEffect(() => {
        if (!chart.current) return
        const observer = new ResizeObserver(([entry]) => {
            if (entry.contentRect.width <= 0) return
            const width = Math.max(110, Math.floor(entry.contentRect.width))
            const desktopHeight = Number.parseFloat(getComputedStyle(entry.target).getPropertyValue('--score-chart-height'))
            const height = desktopHeight || (width < 420 ? 180 : 215)
            setSize(previous => previous.width === width && previous.height === height ? previous : { width, height })
        })
        observer.observe(chart.current)
        return () => observer.disconnect()
    }, [])

    const plotBottom = height - 32
    const plotHeight = plotBottom - 30
    const plotStart = 48
    const plotEnd = width - 24
    const scoreY = (value: number) => plotBottom - plotHeight * value / 10
    const points = scores.map((item, index) => ({
        ...item,
        x: scores.length === 1 ? (plotStart + plotEnd) / 2 : plotStart + (plotEnd - plotStart) * index / (scores.length - 1),
        y: scoreY(item.value),
        label: formatDayMonth(item.submitted_at.slice(0, 10)),
    }))
    const ticks = [0, 2, 4, 6, 8, 10]
    const first = points[0]
    const last = points[points.length - 1]
    const path = points.map(p => p.x + ',' + p.y).join(' ')
    const labelIntervals = Math.max(1, Math.floor((plotEnd - plotStart) / 65))
    const labelStride = Math.max(1, Math.ceil((points.length - 1) / labelIntervals))
    return (
        <figure ref={chart} className={styles.chart}>
            <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
                <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="var(--dashboard-icon-ink)" stopOpacity=".16" /><stop offset="1" stopColor="var(--dashboard-icon-ink)" stopOpacity=".03" /></linearGradient></defs>
                {ticks.map(tick => <g key={tick}>
                    <line x1="25" x2={width - 10} y1={scoreY(tick)} y2={scoreY(tick)} className={styles.gridline} />
                    <text x="19" y={scoreY(tick) + 4} textAnchor="end">{tick}</text>
                </g>)}
                <path d={`M${path} L${last.x},${plotBottom} L${first.x},${plotBottom} Z`} fill={`url(#${id})`} />
                <polyline points={path} className={styles.chartLine} />
                {points.map(point => <circle key={point.attempt_id} cx={point.x} cy={point.y} r={4.5} className={styles.point}><title>{point.title} · {point.label} · {number.format(point.value)} / 10</title></circle>)}
                {points.map((point, index) => (point === last || (index % labelStride === 0 && index <= points.length - 1 - labelStride)) && <g key={point.attempt_id}>
                    <text x={point.x} y={height - 12} textAnchor="middle">{point.label}</text>
                    <text x={point.x} y={point.y - 13} textAnchor="middle" className={styles.pointValue}>{number.format(point.value)}</text>
                </g>)}
            </svg>
            <figcaption className="sr-only">
                {gradedText(scores)}
            </figcaption>
        </figure>
    )
}

function gradedText(scores: (ExamScore & { value: number })[]) {
    return scores.map(item => item.title + ', ngày ' + formatDayMonth(item.submitted_at.slice(0, 10)) + ', ' + number.format(item.value) + ' trên 10').join('. ')
}
