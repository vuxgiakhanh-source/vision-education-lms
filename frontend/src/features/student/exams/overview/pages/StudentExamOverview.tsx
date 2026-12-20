import { BarChart3, CalendarDays, ChartLine, ChevronDown, Clock3, Trophy } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { StudentPageBanner } from '../../../../../components/layout/student/StudentPageBanner'
import { formatCenterDate } from '../../../../../lib/date'
import { StudentExamScores, type StudentScoreSummary } from '../components/StudentExamScores'
import { schoolTerm } from '../components/useTermScores'
import { StudentExamStatistics, type StatisticsPreview } from '../components/StudentExamStatistics'
import { StudentExamLeaderboard } from '../../leaderboard/StudentExamLeaderboard'
import { StudentExamList, type StudentExamListProps } from '../components/StudentExamList'
import styles from '../components/StudentExamOverview.module.css'

const views = [
    { id: 'exams', label: 'Kỳ thi', icon: CalendarDays },
    { id: 'history', label: 'Lịch sử thi', icon: Clock3 },
    { id: 'ranking', label: 'Bảng xếp hạng', icon: BarChart3 },
    { id: 'stats', label: 'Thống kê', icon: ChartLine },
] as const

type ExamOverviewProps = StudentExamListProps & {
    previewScores?: StudentScoreSummary
    statisticsPreview?: StatisticsPreview
}

export function StudentExamOverview({ exams, starting, startError, onEnter, onReview, onReload, previewScores, statisticsPreview }: ExamOverviewProps) {
    const [view, setView] = useState<(typeof views)[number]['id']>('exams')
    const [filter, setFilter] = useState('all')
    const [kindFilter, setKindFilter] = useState('all')
    const [term, setTerm] = useState(() => statisticsPreview ? '1' : schoolTerm(formatCenterDate(new Date())).term)
    const tabId = useId()
    const currentView = views.find(item => item.id === view) ?? views[0]

    function handleTabKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const currentIndex = views.indexOf(currentView)
        let nextIndex: number
        switch (event.key) {
            case 'ArrowRight':
                nextIndex = (currentIndex + 1) % views.length
                break
            case 'ArrowLeft':
                nextIndex = (currentIndex + views.length - 1) % views.length
                break
            case 'Home':
                nextIndex = 0
                break
            case 'End':
                nextIndex = views.length - 1
                break
            default:
                return
        }

        event.preventDefault()
        setView(views[nextIndex].id)
        event.currentTarget.querySelectorAll('button')[nextIndex]?.focus()
    }

    return (
        <div className={styles.overview} data-student-exam-overview>
            <div>
                <StudentPageBanner title="Phòng thi ảo" icon={<Trophy />}>
                    <p>Tham gia các kỳ thi và theo dõi kết quả của bạn.</p>
                </StudentPageBanner>

                <div className={styles.tabHeader}>
                    <div role="tablist" aria-label="Mục trong Phòng thi ảo" className={styles.tabs} onKeyDown={handleTabKeyDown}>
                        {views.map(({ id, label, icon: Icon }) => (
                            <button key={id} id={`${tabId}-${id}`} type="button" role="tab" aria-selected={view === id}
                                tabIndex={view === id ? 0 : -1} onClick={() => setView(id)}>
                                <Icon aria-hidden="true" />{label}
                            </button>
                        ))}
                    </div>
                    {view === 'stats' && (
                        <span className={`${styles.selectWrap} ${styles.termFilter}`}>
                            <select aria-label="Học kỳ thống kê" value={term} onChange={event => setTerm(event.target.value)}>
                                <option value="1">Học kỳ 1</option>
                                <option value="2">Học kỳ 2</option>
                            </select>
                            <ChevronDown aria-hidden="true" />
                        </span>
                    )}
                </div>
            </div>

            <div role="tabpanel" aria-labelledby={`${tabId}-${view}`}
                className={`${styles.columns} ${view === 'history' ? '@min-[61rem]/student-exams:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]! @min-[61rem]/student-exams:gap-4!' : ''}`}
                data-view={view} data-preview={previewScores ? true : undefined}>
                {view === 'stats' ? <StudentExamStatistics preview={statisticsPreview} term={term} /> : view === 'ranking' ? <StudentExamLeaderboard /> : <>
                    <StudentExamList exams={exams} starting={starting} startError={startError}
                        onEnter={onEnter} onReview={onReview} onReload={onReload} view={view}
                        filter={filter} kindFilter={kindFilter} onFilterChange={setFilter} onKindFilterChange={setKindFilter} />
                    {view === 'history' && <StudentExamScores firstTerm={previewScores} term={term} onTermChange={setTerm} />}
                </>}
            </div>
        </div>
    )
}
