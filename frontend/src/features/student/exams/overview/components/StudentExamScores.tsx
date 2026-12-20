import { BarChart3, ChevronDown, Target, Trophy } from 'lucide-react'
import { useId, type CSSProperties } from 'react'
import { EmptyState } from '../../../../../components/EmptyState'
import { useTermScores } from './useTermScores'
import styles from './StudentExamOverview.module.css'

export type StudentScoreSummary = {
    average: number
    bestRank: string
    accuracy: number
    trend: number[]
}

const number = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function StudentExamScores({ firstTerm, term, onTermChange }: {
    firstTerm?: StudentScoreSummary
    term: string
    onTermChange: (term: string) => void
}) {
    const { rows, graded, average, best, retry } = useTermScores(term, firstTerm ? [] : undefined)
    const preview = term === '1' ? firstTerm : undefined
    const mean = preview?.average ?? average
    const trend = preview?.trend ?? graded.slice(-5).map(item => item.value)

    return (
        <aside className={styles.panel} aria-labelledby="student-exam-score-title">
            <div className={styles.panelHeader}>
                <h2 id="student-exam-score-title" className={`${styles.heading} text-[1.1rem]! font-[750]! tracking-[-.025em]!`}><BarChart3 aria-hidden="true" />Thống kê điểm thi</h2>
                <span className={styles.selectWrap}>
                    <select aria-label="Học kỳ thống kê" value={term} onChange={event => onTermChange(event.target.value)}>
                        <option value="1">Học kỳ 1</option>
                        <option value="2">Học kỳ 2</option>
                    </select>
                    <ChevronDown aria-hidden="true" />
                </span>
            </div>
            {rows === null ? <p role="status" className="py-4">Đang tải điểm thi…</p> : rows === 'failed' ? (
                <div role="alert" className="py-4">
                    Chưa tải được điểm thi.
                    <button type="button" className={styles.enter} onClick={retry}>Thử lại</button>
                </div>
            ) : mean !== null ? (
                <>
                    <div className={styles.progress}>
                        <div className={styles.ring} style={{ '--score-angle': `${mean * 29.4}deg` } as CSSProperties}>
                            <strong>{number.format(mean)}</strong>
                            <span>Điểm TB / 10</span>
                        </div>
                        <dl className={styles.metrics}>
                            <div className={styles.metric}>
                                <dt><Trophy className={styles.rankIcon} aria-hidden="true" /><span>{preview ? 'Xếp hạng cao nhất' : 'Điểm cao nhất'}</span></dt>
                                <dd>{preview ? preview.bestRank : best === null ? '—' : number.format(best) + ' / 10'}</dd>
                            </div>
                            <div className={styles.metric}>
                                <dt><Target className={styles.accuracyIcon} aria-hidden="true" /><span>{preview ? 'Tỉ lệ đúng trung bình' : 'Lượt đã chấm'}</span></dt>
                                <dd>{preview ? preview.accuracy + '%' : graded.length}</dd>
                            </div>
                        </dl>
                    </div>
                    {trend.length > 0 && <ScoreChart scores={trend} offset={Math.max(0, graded.length - trend.length)} />}
                </>
            ) : (
                <EmptyState icon={BarChart3} title="Chưa có điểm thi trong học kỳ này." className={styles.scoreEmpty}>
                    Điểm sẽ hiện sau khi em nộp bài và bài được chấm.
                </EmptyState>
            )}
        </aside>
    )
}

function ScoreChart({ scores, offset }: { scores: number[]; offset: number }) {
    const id = useId()
    const points = scores.map((score, index) => ({
        x: scores.length === 1 ? 200 : 34 + index * 352 / Math.max(1, scores.length - 1),
        y: 150 - score * 15,
    }))
    const first = points[0]
    const last = points.at(-1)
    const line = first && points.slice(1).reduce((path, point, index) => {
        const previous = points[index]
        const middle = (previous.x + point.x) / 2
        return `${path} C${middle} ${previous.y}, ${middle} ${point.y}, ${point.x} ${point.y}`
    }, `M${first.x} ${first.y}`)

    return (
        <figure className={styles.scoreChart}>
            <div className={styles.chartScale} aria-hidden="true">
                {[10, 8, 6, 4, 2, 0].map(tick => <span key={tick}>{tick}</span>)}
            </div>
            <div className={styles.chartPlot} aria-hidden="true">
                {line && last && (
                    <svg viewBox="0 0 400 150" preserveAspectRatio="none">
                        <defs>
                            <linearGradient id={`${id}-area`} x2="0" y2="1">
                                <stop stopColor="#15a4c4" stopOpacity=".3" />
                                <stop offset="1" stopColor="#35bac5" stopOpacity=".05" />
                            </linearGradient>
                            <linearGradient id={`${id}-line`}>
                                <stop stopColor="#007bdc" />
                                <stop offset=".67" stopColor="#00bf76" />
                                <stop offset="1" stopColor="#009daf" />
                            </linearGradient>
                        </defs>
                        <path d={`${line} V150 H${first.x} Z`} fill={`url(#${id}-area)`} />
                        <path d={line} fill="none" stroke={`url(#${id}-line)`} strokeWidth="3" vectorEffect="non-scaling-stroke" />
                        {points.map((point, index) => (
                            <circle key={point.x} cx={point.x} cy={point.y} r={index === points.length - 1 ? 7 : 5}
                                fill={['#007bdc', '#009ebc', '#00b996', '#00bf76', '#009daf'][index % 5]}
                                stroke={index === points.length - 1 ? '#fff' : undefined} strokeWidth="2" />
                        ))}
                    </svg>
                )}
            </div>
            <div className={styles.chartLabels} style={scores.length === 1 ? { justifyContent: 'center', padding: 0 } : undefined} aria-hidden="true">
                {points.map((point, index) => <span key={point.x}>K{offset + index + 1}</span>)}
            </div>
            <figcaption className="sr-only">
                {scores.map((score, index) => `Lượt ${offset + index + 1}, ${number.format(score)} điểm`).join('. ')}
            </figcaption>
        </figure>
    )
}
