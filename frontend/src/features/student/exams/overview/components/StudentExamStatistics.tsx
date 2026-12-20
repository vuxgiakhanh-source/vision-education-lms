import { Award, ChartNoAxesColumnIncreasing, SquareCheck, Target, TrendingUp } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { schoolTerm, useTermScores } from './useTermScores'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import type { ExamScore } from '../services/studentExamStatisticsService'
import { EmptyState } from '../../../../../components/EmptyState'
import { formatCenterDate, formatDayMonth } from '../../../../../lib/date'
import layout from './StudentExamOverview.module.css'
import styles from './StudentExamStatistics.module.css'

type Topic = { name: string; correct: number; total: number }
export type StatisticsPreview = { scores: ExamScore[] }

const number = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const panelHeading = `${layout.heading} text-[1.1rem]! font-[750]! tracking-[-.025em]!`
const topicTones = {
    low: 'bg-rose-100! [&>span]:bg-rose-500!',
    mid: 'bg-amber-100! [&>span]:bg-amber-500!',
    high: 'bg-emerald-100! [&>span]:bg-emerald-600!',
}

export function StudentExamStatistics({ preview, term }: { preview?: StatisticsPreview; term: string }) {
    const [expandedTerm, setExpandedTerm] = useState<string | null>(null)
    const { rows, attempts, graded, average, best, retry } = useTermScores(term, preview?.scores)
    const allTopics = expandedTerm === term
    const [topicRows, setTopicRows] = useState<(Topic & { submitted_at: string })[]>()
    const [topicError, setTopicError] = useState(false)
    const [topicRetry, setTopicRetry] = useState(0)
    const live = useLiveRevision(!preview, 'exams', 'scores')
    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        authenticatedApi.get<(Topic & { submitted_at: string })[]>('/student/exams/topic-breakdown', {
            signal: controller.signal,
        }).then(response => {
            if (controller.signal.aborted) return
            setTopicRows(response.data)
            setTopicError(false)
        }).catch(() => {
            if (!controller.signal.aborted) setTopicError(true)
        })
        return () => controller.abort()
    }, [preview, live, topicRetry])
    const currentYear = schoolTerm(formatCenterDate(new Date())).year
    const grouped = new Map<string, Topic>()
    for (const item of topicRows ?? []) {
        const period = schoolTerm(item.submitted_at)
        if (period.term !== term || period.year !== currentYear) continue
        const totals = grouped.get(item.name) ?? { name: item.name, correct: 0, total: 0 }
        totals.correct += item.correct
        totals.total += item.total
        grouped.set(item.name, totals)
    }
    const topics = [...grouped.values()].sort((a, b) => a.correct / a.total - b.correct / b.total)
    const displayedTopics = allTopics ? topics : topics.slice(0, 6)
    const tiles = [
        { label: 'Số bài thi đã làm', value: Array.isArray(rows) ? attempts.length : '—', icon: SquareCheck, tone: 'bg-[#e3eeff] text-[#225fc7]' },
        { label: 'Điểm trung bình', value: average === null ? '—' : number.format(average) + ' / 10', icon: ChartNoAxesColumnIncreasing, tone: 'bg-[#d2f7e5] text-[#036647]' },
        { label: 'Điểm cao nhất', value: best === null ? '—' : number.format(best) + ' / 10', icon: Award, tone: 'bg-[#fff1dc] text-[#945b16]' },
    ]

    return (
        <section className={styles.statistics} aria-label="Thống kê">
            {rows === null && <p role="status" className={styles.empty}>Đang tải điểm thi…</p>}
            {rows === 'failed' && <div role="alert" className={styles.empty}>
                Chưa tải được điểm thi.
                <button type="button" className={styles.action} onClick={retry}>Thử lại</button>
            </div>}
            <dl className={styles.tiles}>
                {tiles.map(({ label, value, icon: Icon, tone }) => (
                    <div key={label} className={styles.tile}>
                        <span className={`${styles.tileIcon} rounded-[.65rem]! @min-[38rem]/student-exams:size-10! [&_svg]:size-[52%]! ${tone}`}><Icon aria-hidden="true" /></span>
                        <div className="min-w-0">
                            <dt className="text-[.75rem]! font-semibold! @min-[38rem]/student-exams:text-[.84rem]!">{label}</dt>
                            <dd className="text-[1rem]! font-bold! @min-[38rem]/student-exams:text-[1.5rem]!">{value}</dd>
                        </div>
                    </div>
                ))}
            </dl>
            <div className={styles.details}>
                <section className={layout.panel} aria-labelledby="exam-trend-title">
                    <div className={styles.detailHeader}>
                        <h2 id="exam-trend-title" className={panelHeading}><TrendingUp aria-hidden="true" />Điểm theo lần thi</h2>
                        {graded.length > 0 && <span className={styles.scale}>Thang điểm 10</span>}
                    </div>
                    {graded.length > 0 ? <ScoreTrend scores={graded.slice(-12)} /> : Array.isArray(rows) &&
                        <EmptyState icon={TrendingUp} title="Chưa có điểm thi trong học kỳ này.">
                            Mỗi lần thi được chấm sẽ thêm một điểm vào biểu đồ.
                        </EmptyState>}
                    {graded.length > 12 && <p className={styles.note}>Hiển thị 12 lần thi gần nhất.</p>}
                </section>
                <section className={layout.panel} aria-labelledby="exam-topics-title">
                    <div className={styles.detailHeader}>
                        <div>
                            <h2 id="exam-topics-title" className={panelHeading}><Target aria-hidden="true" />Tỉ lệ trả lời đúng theo chủ đề</h2>
                            <p className={styles.note}>{topics.length > 0 ? `${displayedTopics.length} trong ${topics.length} chủ đề` : null}</p>
                        </div>
                        {topics.length > 6 && <button type="button" className={styles.topicsAction} aria-expanded={allTopics}
                            aria-controls="student-exam-topics" onClick={() => setExpandedTerm(allTopics ? null : term)}>{allTopics ? 'Thu gọn' : 'Xem tất cả'}</button>}
                    </div>
                    {topicError ? <p role="alert">Chưa tải được chủ đề. <button type="button" onClick={() => setTopicRetry(n => n + 1)}>Thử lại</button></p>
                        : !topicRows && !preview ? <p role="status">Đang tải thống kê…</p>
                        : topics.length === 0 && <p>Chưa có câu hỏi được gắn chủ đề trong kết quả đã công bố.</p>}
                    <ul id="student-exam-topics" className={styles.topics}>
                        {displayedTopics.map(({ name, correct, total }) => {
                            const percent = Math.round(100 * correct / total)
                            const level = percent < 40 ? 'low' : percent < 65 ? 'mid' : 'high'
                            return <li key={name} className="min-h-9! border-[#e3ebf7]! text-[.82rem]!">
                                <strong className="font-semibold">{name}</strong><span className={styles.topicCount}>{correct}/{total} câu</span>
                                <span className={`${styles.topicTrack} ${topicTones[level]}`} aria-hidden="true">
                                    <span style={{ inlineSize: percent + '%' }} />
                                </span>
                                <strong className="font-bold">{percent}%</strong>
                            </li>
                        })}
                    </ul>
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
    const plotStart = 37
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
    const bubbleX = Math.min(width - 56, Math.max(29, last.x - 28))
    const bubbleY = Math.max(0, last.y - 31)
    return (
        <figure ref={chart} className={styles.chart}>
            <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
                <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="var(--exam-blue)" stopOpacity=".16" /><stop offset="1" stopColor="var(--exam-blue)" stopOpacity=".03" /></linearGradient></defs>
                {ticks.map(tick => <g key={tick}>
                    <line x1="25" x2={width - 10} y1={scoreY(tick)} y2={scoreY(tick)} className={styles.gridline} />
                    <text x="19" y={scoreY(tick) + 4} textAnchor="end">{tick}</text>
                </g>)}
                {points.map((point, index) => <g key={point.attempt_id}>
                    {(point === last || (index % labelStride === 0 && index <= points.length - 1 - labelStride)) &&
                        <text x={point.x} y={height - 12} textAnchor="middle">{point.label}</text>}
                </g>)}
                <path d={`M${path} L${last.x},${plotBottom} L${first.x},${plotBottom} Z`} fill={`url(#${id})`} />
                <polyline points={path} className={styles.chartLine} />
                {points.map(point => <circle key={point.attempt_id} cx={point.x} cy={point.y} r={point === last ? 6 : 4.5} className={styles.point}><title>{point.title} · {point.label} · {number.format(point.value)} / 10</title></circle>)}
                <rect x={bubbleX} y={bubbleY} width="56" height="25" rx="7" className={styles.bubbleFill} />
                <text x={bubbleX + 28} y={bubbleY + 17} textAnchor="middle" className={styles.bubble}>{number.format(last.value)}</text>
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
