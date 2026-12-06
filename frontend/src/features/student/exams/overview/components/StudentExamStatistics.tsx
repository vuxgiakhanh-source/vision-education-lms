import { Award, ChartNoAxesColumnIncreasing, SquareCheck, Target, TrendingUp } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { authenticatedApi } from '../../../../auth/session/authenticatedApi'
import { EmptyState } from '../../../../../components/EmptyState'
import { formatCenterDate, formatDayMonth } from '../../../../../lib/date'
import layout from './StudentExamOverview.module.css'
import styles from './StudentExamStatistics.module.css'

type ExamScore = {
    attempt_id: number
    title: string
    submitted_at: string
    score: number | string | null
    max_score: number | string | null
}

type Topic = { name: string; correct: number; total: number }
export type StatisticsPreview = { scores: ExamScore[] }

const sampleTopics: Topic[] = [
    { name: 'Tích phân', correct: 4, total: 12 },
    { name: 'Hàm số mũ và logarit', correct: 5, total: 10 },
    { name: 'Hình học không gian', correct: 6, total: 10 },
    { name: 'Xác suất có điều kiện', correct: 8, total: 12 },
    { name: 'Ứng dụng đạo hàm', correct: 9, total: 12 },
    { name: 'Tọa độ trong không gian', correct: 8, total: 10 },
    { name: 'Cấp số nhân', correct: 9, total: 11 },
    { name: 'Hàm số lượng giác', correct: 10, total: 12 },
    { name: 'Nguyên hàm', correct: 11, total: 12 },
    { name: 'Bất phương trình', correct: 12, total: 13 },
    { name: 'Tổ hợp', correct: 14, total: 15 },
    { name: 'Giới hạn', correct: 10, total: 10 },
].toSorted((a, b) => a.correct / a.total - b.correct / b.total)

const number = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function schoolTerm(date: string) {
    const year = Number(date.slice(0, 4))
    const month = Number(date.slice(5, 7))
    const startYear = month >= 9 ? year : year - 1
    return { year: startYear, term: month >= 9 || month === 1 ? '1' : '2' }
}

function normalizedScore(item: ExamScore) {
    return item.score !== null && item.max_score !== null && Number(item.max_score) > 0
        ? Math.max(0, Math.min(10, 10 * Number(item.score) / Number(item.max_score)))
        : null
}

export function StudentExamStatistics({ preview, term }: { preview?: StatisticsPreview; term: string }) {
    const current = schoolTerm(formatCenterDate(new Date()))
    const [loaded, setLoaded] = useState<ExamScore[] | 'failed' | null>(null)
    const [reload, setReload] = useState(0)
    const [expandedTerm, setExpandedTerm] = useState<string | null>(null)

    useEffect(() => {
        if (preview) return
        const controller = new AbortController()
        void authenticatedApi.get<ExamScore[]>('/student/exams/scores', { signal: controller.signal }).then(
            ({ data }) => { if (!controller.signal.aborted) setLoaded(data) },
            () => { if (!controller.signal.aborted) setLoaded('failed') },
        )
        return () => controller.abort()
    }, [preview, reload])

    const rows = preview?.scores ?? loaded
    const attempts = !Array.isArray(rows) ? [] : rows.filter(item => {
        const submitted = schoolTerm(item.submitted_at)
        return preview ? term === '1' : submitted.year === current.year && submitted.term === term
    })
    const graded = attempts.flatMap(item => {
        const value = normalizedScore(item)
        return value === null ? [] : [{ ...item, value }]
    })
    const scoreValues = graded.map(item => item.value)
    const average = scoreValues.length ? scoreValues.reduce((sum, value) => sum + value, 0) / scoreValues.length : null
    const best = scoreValues.length ? Math.max(...scoreValues) : null
    const allTopics = expandedTerm === term
    const displayedTopics = allTopics ? sampleTopics : sampleTopics.slice(0, 6)
    const tiles = [
        { label: 'Số bài thi đã làm', value: Array.isArray(rows) ? attempts.length : '—', icon: SquareCheck, color: 'blue' },
        { label: 'Điểm trung bình', value: average === null ? '—' : number.format(average) + ' / 10', icon: ChartNoAxesColumnIncreasing, color: 'green' },
        { label: 'Điểm cao nhất', value: best === null ? '—' : number.format(best) + ' / 10', icon: Award, color: 'amber' },
    ]

    return (
        <section className={styles.statistics} aria-label="Thống kê">
            {rows === null && <p role="status" className={styles.empty}>Đang tải điểm thi…</p>}
            {rows === 'failed' && <div role="alert" className={styles.empty}>
                Chưa tải được điểm thi.
                <button type="button" className={styles.action} onClick={() => { setLoaded(null); setReload(reload + 1) }}>Thử lại</button>
            </div>}
            <dl className={styles.tiles}>
                {tiles.map(({ label, value, icon: Icon, color }) => (
                    <div key={label} className={styles.tile}>
                        <span className={`${styles.tileIcon} ${layout.statusIcon}`} data-color={color}><Icon aria-hidden="true" /></span>
                        <div><dt>{label}</dt><dd>{value}</dd></div>
                    </div>
                ))}
            </dl>
            <div className={styles.details}>
                <section className={layout.panel} aria-labelledby="exam-trend-title">
                    <div className={styles.detailHeader}>
                        <h2 id="exam-trend-title" className={layout.heading}><TrendingUp aria-hidden="true" />Điểm theo lần thi</h2>
                        {graded.length > 0 && <span className={styles.scale}>Thang điểm 10</span>}
                    </div>
                    {graded.length > 0 ? <ScoreTrend scores={graded.slice(-12)} /> :
                        <EmptyState icon={TrendingUp} title="Chưa có điểm thi trong học kỳ này.">
                            Mỗi lần thi được chấm sẽ thêm một điểm vào biểu đồ.
                        </EmptyState>}
                    {graded.length > 12 && <p className={styles.note}>Hiển thị 12 lần thi gần nhất.</p>}
                </section>
                <section className={layout.panel} aria-labelledby="exam-topics-title">
                    <div className={styles.detailHeader}>
                        <div>
                            <h2 id="exam-topics-title" className={layout.heading}><Target aria-hidden="true" />Tỉ lệ trả lời đúng theo chủ đề</h2>
                            <p className={styles.note}>Dữ liệu mẫu · {displayedTopics.length} trong {sampleTopics.length} chủ đề</p>
                        </div>
                        <button type="button" className={styles.topicsAction} aria-expanded={allTopics}
                            aria-controls="student-exam-topics" onClick={() => setExpandedTerm(allTopics ? null : term)}>{allTopics ? 'Thu gọn' : 'Xem tất cả'}</button>
                    </div>
                    <ul id="student-exam-topics" className={styles.topics}>
                        {displayedTopics.map(({ name, correct, total }) => {
                            const percent = Math.round(100 * correct / total)
                            return <li key={name}>
                                <strong>{name}</strong><span className={styles.topicCount}>{correct}/{total} câu</span>
                                <span className={styles.topicTrack} aria-hidden="true" data-level={percent < 40 ? 'low' : percent < 65 ? 'mid' : 'high'}>
                                    <span style={{ inlineSize: percent + '%' }} />
                                </span>
                                <strong>{percent}%</strong>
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
