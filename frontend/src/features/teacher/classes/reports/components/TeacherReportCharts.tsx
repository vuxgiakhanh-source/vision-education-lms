import { Award, ChartNoAxesColumnIncreasing, TrendingUp } from 'lucide-react'
import { scoreFormat } from '../../../../../lib/score'
import type { ReportSummary } from '../services/reportService'
import s from './TeacherClassReport.module.css'

const colors = ['#58c8b4', '#719fff', '#c4a9ff', '#ffd887']
const labels = ['Giỏi', 'Khá', 'Trung bình', 'Yếu']
const bands = ['0 – <3', '3 – <5', '5 – <7', '7 – <9', '9 – 10']

export function TeacherReportCharts({ data }: { data: ReportSummary }) {
    const scores = data.current.students.flatMap(row => row.score ?? [])
    const counts = bands.map(() => 0)
    const levels = labels.map(() => 0)
    for (const mark of scores) {
        counts[mark < 3 ? 0 : mark < 5 ? 1 : mark < 7 ? 2 : mark < 9 ? 3 : 4]++
        levels[mark >= 8 ? 0 : mark >= 6.5 ? 1 : mark >= 5 ? 2 : 3]++
    }
    const max = Math.max(1, ...counts)
    const step = 360 / (scores.length || 1)
    const segments = levels.map((n, i) => {
        const start = levels.slice(0, i).reduce((a,b) => a+b, 0) * step
        const angle = start + n * step
        return colors[i] + ' ' + start + 'deg ' + angle + 'deg'
    })

    return <div className={s.charts}>
        <section>
            <h3><ChartNoAxesColumnIncreasing />Phân bố điểm học sinh</h3>
            <div className={s.bars}>
                {counts.map((n, i) => <div key={bands[i]}>
                    <b>{scores.length ? n : '—'}</b><i style={{ height: (n / max * 78) + '%' }} /><small>{bands[i]}</small>
                </div>)}
            </div>
        </section>
        <section>
            <h3><Award />Xếp loại học lực</h3>

                <div className={s.breakdown}>
                    <div className={s.ring} style={{ background: scores.length ? 'conic-gradient(' + segments.join(',') + ')' : '#e7edf7' }}>
                        <span><b>{scores.length}</b>học sinh</span>
                    </div>
                    <div>{levels.map((n, i) => <p key={labels[i]}>
                        <i style={{ background: colors[i] }} />{labels[i]}<strong>{scores.length ? Math.round(n * 100 / scores.length) + '% (' + n + ')' : '—'}</strong>
                    </p>)}</div>
                </div>
                <small>Giỏi ≥ 8 · Khá ≥ 6,5 · Trung bình ≥ 5 · Yếu &lt; 5</small>
        </section>
        <section>
            <h3><TrendingUp />Xu hướng điểm trung bình</h3>
            <svg viewBox="0 0 300 146" className={s.line} aria-label="Điểm trung bình 5 tháng" role="img">
                {[0, 2, 4, 6, 8, 10].map(n => <g key={n}>
                    <text x="10" y={121 - n * 10}>{n}</text>
                    <path d={'M25 ' + (118 - n * 10) + 'h268'} stroke="#e2eaf6" />
                </g>)}
                {data.trend.map(({ month, score }, i) => {
                    const x = 38 + i * 60
                    const y = 118 - (score ?? 0) * 10
                    const prev = data.trend[i - 1]?.score
                    return <g key={month}>
                        <text x={x} y="139">Th {Number(month.slice(5))}</text>
                        {score != null && prev != null && <>
                            <polygon points={[[x-60,118],[x-60,118-prev*10],[x,y],[x,118]].join(' ')} fill="#eaf4ff" />
                            <line x1={x-60} y1={118-prev*10} x2={x} y2={y} stroke="#368aff" strokeWidth="2" />
                        </>}
                        {score != null && <circle cx={x} cy={y} r="4" fill="#368aff" stroke="white" />}
                        <text x={x} y={y-9}>{score == null ? '—' : scoreFormat.format(score)}</text>
                    </g>
                })}
            </svg>
        </section>
    </div>
}
