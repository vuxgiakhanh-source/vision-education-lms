import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowRight, BookOpen, ChartNoAxesCombined, CheckCircle2, ChevronDown, ClipboardList, Clock, FileText, Target, type LucideIcon } from 'lucide-react'
import type { PracticeHistoryItem, QuestionSummary } from '../types/studentPracticeTypes'
import styles from '../StudentPractice.module.css'

type Totals = { correct: number; wrong: number }

export function practiceBreakdown(summary: QuestionSummary[], period: number) {
  const groups = new Map<string, Totals & { chapter: string; type: string }>()
  for (const { chapter, topic, checks } of summary) {
    if (!chapter) continue
    const key = JSON.stringify([chapter, topic])
    const group = groups.get(key) ?? { chapter, type: topic, correct: 0, wrong: 0 }
    for (const [days, right] of checks) {
      if (days >= period) continue
      if (right) group.correct++
      else group.wrong++
    }
    if (group.correct + group.wrong) groups.set(key, group)
  }
  const breakdown = Array.from(groups.values())
  const chapters = [...new Set(breakdown.map(item => item.chapter))].map(chapter => {
    const types = breakdown.filter(item => item.chapter === chapter)
    const correct = types.reduce((sum, item) => sum + item.correct, 0)
    const wrong = types.reduce((sum, item) => sum + item.wrong, 0)
    return { chapter, types, correct, checked: correct + wrong }
  })
  const suggestions = breakdown.filter(item => item.type && item.wrong > 0).sort((first, second) =>
    accuracy(first.correct, first.correct + first.wrong) - accuracy(second.correct, second.correct + second.wrong) || second.wrong - first.wrong,
  )
  chapters.sort((a, b) => a.correct / a.checked - b.correct / b.checked)
  return { chapters, suggestions: suggestions.slice(0, 3) }
}

const countFormat = new Intl.NumberFormat('vi-VN')
const accuracy = (correct: number, checked: number) => checked ? Math.round(100 * correct / checked) : 0

function formatStudyTime(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60

  return (
    <>
      {hours > 0 && <span className={styles.statsDurationPart}>{hours} <span>giờ</span></span>}
      {hours > 0 && remainder > 0 && ' '}
      {(!hours || remainder > 0) && <span className={styles.statsDurationPart}>{remainder} <span>phút</span></span>}
    </>
  )
}

function StatisticsTrend({ points }: { points: { date: string; percent: number }[] }) {
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const element = canvas.current
    const context = element?.getContext('2d')
    if (!element || !context) return

    function draw() {
      if (!element || !context) return
      const { width, height } = element.getBoundingClientRect()
      if (!width || !height) return
      const scale = window.devicePixelRatio || 1
      element.width = Math.round(width * scale)
      element.height = Math.round(height * scale)
      context.scale(scale, scale)

      const paddingX = 9
      const paddingY = 10
      const bottom = height - paddingY
      const x = (index: number) => paddingX + index * (width - paddingX * 2) / Math.max(1, points.length - 1)
      const y = (percent: number) => bottom - percent * (height - paddingY * 2) / 100
      const colors = getComputedStyle(element)
      context.strokeStyle = colors.getPropertyValue('--dashboard-card-line').trim()
      context.lineWidth = 1
      for (const level of [0, 25, 50, 75, 100]) {
        context.beginPath()
        context.moveTo(0, y(level))
        context.lineTo(width, y(level))
        context.stroke()
      }

      const area = context.createLinearGradient(0, 0, 0, bottom)
      area.addColorStop(0, colors.getPropertyValue('--dashboard-blue-fill').trim())
      area.addColorStop(1, '#fbfcfe')
      context.beginPath()
      context.moveTo(x(0), bottom)
      points.forEach(({ percent }, index) => context.lineTo(x(index), y(percent)))
      context.lineTo(x(points.length - 1), bottom)
      context.closePath()
      context.fillStyle = area
      context.fill()

      context.beginPath()
      context.moveTo(x(0), y(points[0].percent))
      points.slice(1).forEach(({ percent }, index) => context.lineTo(x(index + 1), y(percent)))
      context.lineJoin = 'round'
      context.strokeStyle = colors.getPropertyValue('--dashboard-icon-ink').trim()
      context.lineWidth = 2.5
      context.stroke()
      points.forEach(({ percent }, index) => {
        context.beginPath()
        context.arc(x(index), y(percent), 4, 0, Math.PI * 2)
        context.fillStyle = '#fff'
        context.fill()
        context.stroke()
      })
    }

    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(element)
    return () => observer.disconnect()
  }, [points])

  const ticks = points.length <= 5 ? points : [0, 1, 2, 3, 4].map(tick =>
    points[Math.round(tick * (points.length - 1) / 4)],
  )
  return (
    <figure className={styles.statsTrend}>
      <div className={styles.statsAxis} aria-hidden="true"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
      <div className={styles.statsPlot} aria-hidden="true"><canvas ref={canvas} /></div>
      <div className={styles.statsDates} aria-hidden="true">{ticks.map(({ date }) => <span key={date}>{date}</span>)}</div>
      <figcaption className="sr-only">Tỷ lệ đúng theo ngày. {points.map(({ date, percent }) => `${date}: ${percent}%`).join(', ')}.</figcaption>
    </figure>
  )
}

type MetricProps = { label: string; value: ReactNode; Icon: LucideIcon; tone: string }

function PracticeMetric({ Icon, label, value, tone }: MetricProps) {
  return (
    <div data-tone={tone} className={styles.statsMetric}>
      <span className={styles.statsMetricIcon}><Icon aria-hidden="true" strokeWidth={1.8} /></span>
      <div className={styles.statsMetricText}>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  )
}

export function StudentPracticeStatistics({ items, summary, period, onPractice, children }: {
  summary: QuestionSummary[]
  items: PracticeHistoryItem[]
  period: number
  onPractice: (chapter: string, type: string) => void
  children: ReactNode
}) {
  const { chapters, suggestions } = practiceBreakdown(summary, period)
  const singles = summary.flatMap(item => item.singles).filter(([, days]) => days < period)
  const papers = new Set(items.map(item => item.paper_id)).size
  const minutes = Math.round(items.reduce((sum, item) => sum + item.seconds, 0) / 60)
  const practiced = singles.length + items.reduce((sum, item) => sum + item.practiced, 0)
  const correct = singles.filter(([, , right]) => right).length + items.reduce((sum, item) => sum + item.correct, 0)
  const checked = singles.filter(([, , right]) => right !== null).length + items.reduce((sum, item) => sum + item.checked, 0)
  const days = new Map<string, Totals>()
  for (const item of items) {
    if (!item.checked) continue
    const date = item.submitted_at.slice(0, 10)
    const day = days.get(date) ?? { correct: 0, wrong: 0 }
    day.correct += item.correct
    day.wrong += item.checked - item.correct
    days.set(date, day)
  }
  for (const [date, , right] of singles) {
    if (right === null) continue
    const day = days.get(date) ?? { correct: 0, wrong: 0 }
    if (right) day.correct++
    else day.wrong++
    days.set(date, day)
  }
  const points = Array.from(days.keys()).sort().map(date => {
    const day = days.get(date)!
    return {
      date: date.slice(5).split('-').reverse().join('/'),
      percent: accuracy(day.correct, day.correct + day.wrong),
    }
  })
  const metrics = [
    { label: 'Đề đã làm', value: countFormat.format(papers), Icon: ClipboardList, tone: 'blue' },
    { label: 'Tỷ lệ đúng', value: checked ? `${accuracy(correct, checked)}%` : '—', Icon: CheckCircle2, tone: 'green' },
    { label: 'Thời gian ôn luyện', value: formatStudyTime(minutes), Icon: Clock, tone: 'violet' },
    { label: 'Câu đã luyện', value: countFormat.format(practiced), Icon: FileText, tone: 'amber' },
  ]

  return (
    <div className={styles.statsWorkspace}>
      <section className={styles.statsMetrics} aria-label="Chỉ số luyện tập">
        {metrics.map(metric => <PracticeMetric key={metric.label} {...metric} />)}
      </section>

      <section className={styles.statsPanel} aria-labelledby="practice-by-chapter">
        <header className={styles.statsPanelHead}><h2 id="practice-by-chapter" className={styles.statsTitle}><BookOpen size={19} aria-hidden="true" /> Kết quả theo chương</h2></header>
        <div className={styles.statsChapters}>
          {!chapters.length && <p>Gắn chương cho câu đã làm trong Ngân hàng câu hỏi để xem kết quả.</p>}
          {chapters.map(({ chapter, types, correct: right, checked: total }, index) => <details key={chapter} className={styles.statsChapter} open={index === 0}>
            <summary>
              <strong>{chapter}</strong>
              <span>{right}/{total} câu</span>
              <progress aria-label={`Tỷ lệ đúng chương ${chapter}`} data-attention={accuracy(right, total) < 60} value={accuracy(right, total)} max={100} />
              <b>{accuracy(right, total)}%</b>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <ul>{types.map(item => <li key={item.type}>
              <span>{item.type || 'Chưa gắn dạng'}</span><strong>{item.correct}/{item.correct + item.wrong} câu đúng</strong>
            </li>)}</ul>
          </details>)}
        </div>
      </section>

      <section className={styles.statsPanel} aria-labelledby="practice-suggestions">
        <header className={styles.statsPanelHead}><h2 id="practice-suggestions" className={styles.statsTitle}><Target size={19} aria-hidden="true" /> Gợi ý ôn tập</h2></header>
        <ul className={styles.statsSuggestions}>
          {!suggestions.length && <li>Chưa có câu sai đã gắn dạng trong kỳ này.</li>}
          {suggestions.map(({ chapter, type, correct: right, wrong }) => <li key={`${chapter}-${type}`}>
            <span className={styles.statsSuggestionIcon}><BookOpen size={17} aria-hidden="true" /></span>
            <div><strong>{type}</strong><small>{chapter} · {right}/{right + wrong} câu đúng</small></div>
            <button className={styles.statsAction} onClick={() => onPractice(chapter, type)} aria-label={`Luyện ngay ${type}`}>Luyện ngay <ArrowRight size={15} aria-hidden="true" /></button>
          </li>)}
        </ul>
      </section>

      <section className={`${styles.statsPanel} ${styles.statsTrendPanel}`} aria-labelledby="practice-trend">
        <header className={styles.statsPanelHead}><h2 id="practice-trend" className={styles.statsTitle}><ChartNoAxesCombined size={19} aria-hidden="true" /> Tiến độ theo thời gian</h2></header>
        {points.length ? <StatisticsTrend points={points} /> : <p>Chưa có câu đã đối chiếu.</p>}
      </section>

      <section className={styles.statsPanel} aria-labelledby="practice-history">
        <header className={styles.statsPanelHead}><h2 id="practice-history" className={styles.statsTitle}><Clock size={19} aria-hidden="true" /> Lịch sử luyện tập gần đây</h2></header>
        {children}
      </section>
      <small className={styles.statsNote}>Đề đã làm đếm mỗi đề một lần. Tỷ lệ đúng tính trên câu đã đối chiếu của mọi lượt nộp, bỏ qua câu trống.</small>
    </div>
  )
}
