import { BarChart3, CalendarDays, ChartLine, ChevronDown, ChevronRight, Clock3, FileText, GraduationCap, Play, SquareCheck, Trophy, type LucideIcon } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { StudentPageBanner } from '../../../../../components/layout/student/StudentPageBanner'
import { formatCenterDate, formatDayMonth, formatLocalDateTimeRange } from '../../../../../lib/date'
import { StudentExamScores, type StudentScoreSummary } from '../components/StudentExamScores'
import { schoolTerm, StudentExamStatistics, type StatisticsPreview } from '../components/StudentExamStatistics'
import { StudentExamLeaderboard } from '../../leaderboard/StudentExamLeaderboard'
import type { StudentExam } from '../../room/types/studentExamRoomTypes'
import styles from '../components/StudentExamOverview.module.css'

const views = [
    { id: 'exams', label: 'Kỳ thi', icon: CalendarDays },
    { id: 'history', label: 'Lịch sử thi', icon: Clock3 },
    { id: 'ranking', label: 'Bảng xếp hạng', icon: BarChart3 },
    { id: 'stats', label: 'Thống kê', icon: ChartLine },
] as const

const states = {
    in_progress: { label: 'Đang làm', priority: 0, icon: FileText, color: 'blue' },
    open: { label: 'Đang diễn ra', priority: 1, icon: FileText, color: 'blue' },
    lobby: { label: 'Phòng chờ', priority: 1, icon: Clock3, color: 'blue' },
    upcoming: { label: 'Sắp tới', priority: 2, icon: CalendarDays, color: 'amber' },
    submitted: { label: 'Đã nộp', priority: 3, icon: SquareCheck, color: 'green' },
    closed: { label: 'Đã kết thúc', priority: 3, icon: Clock3, color: 'neutral' },
} satisfies Record<StudentExam['state'], { label: string; priority: number; icon: LucideIcon; color: string }>

export type StudentExamListItem = StudentExam & { question_count?: number }

type ExamOverviewProps = {
    exams: StudentExamListItem[] | 'loading' | 'failed'
    starting: number | null
    startError: string
    onEnter: (examId: number) => void
    onReview?: (examId: number, attemptId: number) => void
    onReload: () => void
    previewScores?: StudentScoreSummary
    statisticsPreview?: StatisticsPreview
}

export function StudentExamOverview({ exams, starting, startError, onEnter, onReview, onReload, previewScores, statisticsPreview }: ExamOverviewProps) {
    const [view, setView] = useState<(typeof views)[number]['id']>('exams')
    const [filter, setFilter] = useState('all')
    const [term, setTerm] = useState(() => statisticsPreview ? '1' : schoolTerm(formatCenterDate(new Date())).term)
    const tabId = useId()
    const currentView = views.find(item => item.id === view) ?? views[0]
    const ViewIcon = currentView.icon
    const sorted = Array.isArray(exams) ? exams.toSorted((a, b) => {
        const priority = states[a.state].priority - states[b.state].priority
        if (priority) return priority
        return a.state === 'upcoming' ? a.opens_at.localeCompare(b.opens_at) : b.opens_at.localeCompare(a.opens_at)
    }) : []
    const visible = sorted.filter(exam => view === 'history'
        ? exam.state === 'submitted' || exam.state === 'closed'
        : filter === 'all' || exam.state === filter)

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
        <div className={styles.overview}>
            <div>
                <StudentPageBanner title="Phòng thi ảo" icon={<Trophy />}>
                    <p className={styles.bannerDescription}>Tham gia các kỳ thi và theo dõi kết quả của bạn.</p>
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

            <div role="tabpanel" aria-labelledby={`${tabId}-${view}`} className={styles.columns}
                data-view={view} data-preview={previewScores ? true : undefined}>
                {view === 'stats' ? <StudentExamStatistics preview={statisticsPreview} term={term} /> : view === 'ranking' ? <StudentExamLeaderboard /> : <>
                <section className={styles.panel} aria-labelledby="student-exams-title">
                    <div className={styles.panelHeader}>
                        <h2 id="student-exams-title" className={styles.heading}>
                            <ViewIcon aria-hidden="true" />
                            {view === 'exams' ? 'Danh sách kỳ thi' : currentView.label}
                        </h2>
                        {view === 'exams' && (
                            <span className={styles.selectWrap}>
                                <select aria-label="Lọc kỳ thi theo trạng thái" value={filter} onChange={event => setFilter(event.target.value)} disabled={!sorted.length}>
                                    <option value="all">Tất cả trạng thái</option>
                                    {Object.entries(states).map(([id, state]) => <option key={id} value={id}>{state.label}</option>)}
                                </select>
                                <ChevronDown aria-hidden="true" />
                            </span>
                        )}
                    </div>
                    {view === 'exams' && startError && <p role="alert" className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-800">{startError}</p>}
                    {exams === 'loading' ? (
                        <p role="status" className="mt-4 text-sm text-slate-600">Đang tải kỳ thi…</p>
                    ) : exams === 'failed' ? (
                        <div className="mt-4">
                            <p role="alert" className="text-sm text-rose-700">Không tải được danh sách kỳ thi.</p>
                            <button type="button" className="mt-2 min-h-11 cursor-pointer rounded-lg bg-blue-50 px-4 text-sm font-semibold text-blue-800" onClick={onReload}>Thử lại</button>
                        </div>
                    ) : visible.length === 0 ? (
                        <p className={styles.empty}>
                            {view === 'history' ? 'Chưa có kỳ thi đã nộp hoặc đã đóng.' : exams.length ? 'Không có kỳ thi ở trạng thái này.' : 'Bạn chưa có kỳ thi được giao.'}
                        </p>
                    ) : (
                        <ul className={styles.examList}>
                            {visible.map(exam => <ExamRow key={exam.exam_id} exam={exam} starting={starting} onEnter={onEnter} onReview={onReview} />)}
                        </ul>
                    )}
                </section>

                <StudentExamScores firstTerm={previewScores} />
                </>}
            </div>
        </div>
    )
}

function ExamRow({ exam, starting, onEnter, onReview }: {
    exam: StudentExamListItem; starting: number | null
    onEnter: (examId: number) => void; onReview?: ExamOverviewProps['onReview']
}) {
    const [expanded, setExpanded] = useState(false)
    const canEnter = exam.state === 'open' || exam.state === 'in_progress' || exam.state === 'lobby'
    const enterLabel = exam.state === 'open' ? 'Vào thi' : exam.state === 'lobby' ? 'Vào phòng chờ' : 'Tiếp tục'
    const { attempt_id: attemptId } = exam
    const state = states[exam.state]
    const StateIcon = state.icon
    const opensOn = exam.opens_at.slice(0, 10)
    const openDay = opensOn === formatCenterDate(new Date()) ? 'Hôm nay' : formatDayMonth(opensOn)
    const detailId = `student-exam-detail-${exam.exam_id}`

    return (
        <li className={styles.examRow} data-state={exam.state} data-active={canEnter || undefined}>
            <span className={`${styles.fileIcon} ${styles.statusIcon}`} data-color={state.color}><StateIcon aria-hidden="true" /></span>
            <div className={styles.examCopy}>
                <h3 className={styles.examTitle}>{exam.title}</h3>
                <div className={styles.examMeta}>
                    <span title={formatLocalDateTimeRange(exam.opens_at, exam.closes_at)}><CalendarDays aria-hidden="true" /><time dateTime={exam.opens_at}>{openDay} · {exam.opens_at.slice(11, 16)}</time></span>
                    <span><Clock3 aria-hidden="true" />{exam.duration_minutes} phút</span>
                    {exam.question_count !== undefined && <span><GraduationCap aria-hidden="true" />{exam.question_count} câu</span>}
                </div>
            </div>
            <div className={styles.rowActions}>
                <span className={styles.badge}>{state.label}</span>
                {canEnter ? <button type="button" disabled={starting !== null} onClick={() => onEnter(exam.exam_id)} className={styles.enter} aria-describedby={detailId}>
                    <Play size={15} aria-hidden="true" />{starting === exam.exam_id ? 'Đang vào…' : enterLabel}
                </button> : exam.state === 'submitted' && attemptId !== null && onReview ? (
                    <button type="button" className={styles.enter} onClick={() => onReview(exam.exam_id, attemptId)}>Xem bài làm</button>
                ) : <button type="button" className={styles.detailsButton} aria-label={`Giờ mở và đóng của ${exam.title}`} aria-expanded={expanded} aria-controls={detailId} onClick={() => setExpanded(value => !value)}>
                    <ChevronRight size={20} aria-hidden="true" />
                </button>}
            </div>
            {canEnter ? <p id={detailId} className="sr-only">Đóng phòng {formatDayMonth(exam.closes_at.slice(0, 10))} · {exam.closes_at.slice(11, 16)}</p> : (
                <p id={detailId} className={styles.examWindow} hidden={!expanded}>Khung giờ thi {formatLocalDateTimeRange(exam.opens_at, exam.closes_at)}</p>
            )}
        </li>
    )
}
