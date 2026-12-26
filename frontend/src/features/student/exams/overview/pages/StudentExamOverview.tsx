import { BarChart3, CalendarDays, ChartLine, Clock3, Trophy } from 'lucide-react'
import { useId, useState, type KeyboardEvent } from 'react'
import { StudentPageBanner } from '../../../../../components/layout/student/StudentPageBanner'
import { StudentExamScores } from '../components/StudentExamScores'
import { StudentExamStatistics } from '../components/StudentExamStatistics'
import { StudentExamLeaderboard } from '../../leaderboard/StudentExamLeaderboard'
import { StudentExamList, type StudentExamListProps } from '../components/StudentExamList'
import { StudentPhoneExams } from '../components/StudentPhoneExams'
import { pendingExams } from '../components/studentPhoneExamText'
import { usePhone } from '../../../../../lib/usePhone'
import styles from '../components/studentExamOverviewClasses'

const views = [
    { id: 'exams', label: 'Kỳ thi', phoneLabel: 'Kỳ thi', icon: CalendarDays },
    { id: 'history', label: 'Lịch sử thi', phoneLabel: 'Lịch sử', icon: Clock3 },
    { id: 'ranking', label: 'Bảng xếp hạng', phoneLabel: 'Xếp hạng', icon: BarChart3 },
    { id: 'stats', label: 'Thống kê', phoneLabel: 'Thống kê', icon: ChartLine },
] as const

export function StudentExamOverview({ exams, starting, startError, onEnter, onReview, onReload }: StudentExamListProps) {
    const phone = usePhone()
    const waiting = Array.isArray(exams) ? pendingExams(exams).length : undefined
    const [view, setView] = useState<(typeof views)[number]['id']>('exams')
    const [filter, setFilter] = useState('all')
    const [kindFilter, setKindFilter] = useState('all')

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
                <StudentPageBanner title="Phòng thi ảo" phoneNote={waiting === undefined ? undefined : waiting ? `${waiting} bài đang chờ em` : 'Không có bài đang chờ em'} icon={<Trophy />}>
                    <p>Tham gia các kỳ thi và theo dõi kết quả của bạn.</p>
                </StudentPageBanner>

                <div className={styles.tabHeader}>
                    <div role="tablist" aria-label="Mục trong Phòng thi ảo" className={styles.tabs} onKeyDown={handleTabKeyDown}>
                        {views.map(({ id, label, phoneLabel, icon: Icon }) => (
                            <button key={id} id={`${tabId}-${id}`} type="button" role="tab" aria-selected={view === id}
                                tabIndex={view === id ? 0 : -1} onClick={() => setView(id)}>
                                <Icon aria-hidden="true" />{phone ? phoneLabel : label}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div role="tabpanel" aria-labelledby={`${tabId}-${view}`}
                className={`${styles.columns} ${view === 'history' ? '@min-[61rem]/student-exams:grid-cols-[minmax(0,2fr)_minmax(19rem,1fr)]! @min-[61rem]/student-exams:gap-4!' : ''}`}
                data-view={view}>
                {view === 'stats' ? <StudentExamStatistics /> : view === 'ranking' ? <StudentExamLeaderboard /> : <>
                    {phone ? <StudentPhoneExams exams={exams} starting={starting} startError={startError}
                        onEnter={onEnter} onReview={onReview} onReload={onReload} view={view} />
                        : <StudentExamList exams={exams} starting={starting} startError={startError}
                            onEnter={onEnter} onReview={onReview} onReload={onReload} view={view}
                            filter={filter} kindFilter={kindFilter} onFilterChange={setFilter} onKindFilterChange={setKindFilter} />}
                    {view === 'history' && <StudentExamScores />}
                </>}
            </div>
        </div>
    )
}
