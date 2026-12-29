import { examKindLabels } from '../../../../../components/exams/examKind'
import { CalendarDays, ChevronRight, Clock3, FileText, GraduationCap, Play, SquareCheck, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { StudentExamEmptyState } from './StudentExamEmptyState'
import { formatCenterDate, formatDayMonth, formatLocalDateTimeRange } from '../../../../../lib/date'
import type { StudentExam } from '../../room/types/studentExamRoomTypes'
import { closedExamLabel } from './studentPhoneExamText'
import styles from './studentExamOverviewClasses'

const states = {
    in_progress: { label: 'Đang làm', priority: 0, icon: FileText, color: 'blue' },
    open: { label: 'Đang diễn ra', priority: 1, icon: FileText, color: 'blue' },
    lobby: { label: 'Phòng chờ', priority: 1, icon: Clock3, color: 'blue' },
    upcoming: { label: 'Sắp tới', priority: 2, icon: CalendarDays, color: 'amber' },
    submitted: { label: 'Đã nộp', priority: 3, icon: SquareCheck, color: 'green' },
    closed: { label: 'Đã kết thúc', priority: 3, icon: Clock3, color: 'neutral' },
} satisfies Record<StudentExam['state'], { label: string; priority: number; icon: LucideIcon; color: string }>

const kindColors = {
    exam: 'bg-[#e3eeff]! text-[#225fc7]!',
    homework: 'bg-[#eee5ff]! text-[#6332af]!',
    practice: 'bg-[#d2f7e5]! text-[#036647]!',
}

const statusColors = {
    in_progress: 'bg-[#e3eeff]! text-[#225fc7]!',
    open: 'bg-[#d2f7e5]! text-[#036647]!',
    lobby: 'bg-[#e3eeff]! text-[#225fc7]!',
    upcoming: 'bg-[#eee5ff]! text-[#6332af]!',
    submitted: 'bg-[#d2f7e5]! text-[#036647]!',
    closed: 'bg-[#e7edf6]! text-[#405673]!',
}

export type StudentExamListItem = StudentExam & { question_count?: number }

export type StudentExamListProps = {
    exams: StudentExamListItem[] | 'loading' | 'failed'
    starting: number | null
    startError: string
    onEnter: (examId: number) => void
    onReview?: (examId: number, attemptId: number) => void
    onReload: () => void
}

export function StudentExamList({
    exams, starting, startError, onEnter, onReview, onReload, view, filter, kindFilter, onFilterChange, onKindFilterChange,
}: StudentExamListProps & {
    view: 'exams' | 'history'
    filter: string
    kindFilter: string
    onFilterChange: (value: string) => void
    onKindFilterChange: (value: string) => void
}) {
    const ViewIcon = view === 'exams' ? CalendarDays : Clock3
    const sorted = Array.isArray(exams) ? exams.toSorted((a, b) => {
        const priority = states[a.state].priority - states[b.state].priority
        if (priority) return priority
        return a.state === 'upcoming' ? a.opens_at.localeCompare(b.opens_at) : b.opens_at.localeCompare(a.opens_at)
    }) : []
    const visible = sorted.filter(exam => view === 'history'
        ? exam.state === 'submitted'
        : (filter === 'all' || exam.state === filter) && (kindFilter === 'all' || (exam.kind ?? 'exam') === kindFilter))

    return (
        <section className={`${styles.panel} ${styles.listPanel}`} aria-labelledby="student-exams-title">
            <div className={styles.panelHeader}>
                <h2 id="student-exams-title" className={`${styles.heading} text-[1.1rem]! font-[750]! tracking-[-.02em]!`}>
                    <ViewIcon aria-hidden="true" />
                    {view === 'exams' ? 'Danh sách kỳ thi' : 'Lịch sử thi'}
                </h2>
                {view === 'exams' && (
                    <div className={styles.listFilters}>
                        <span className={styles.selectWrap}>
                            <select aria-label="Lọc kỳ thi theo loại" value={kindFilter} onChange={event => onKindFilterChange(event.target.value)} disabled={!sorted.length}>
                                <option value="all">Tất cả loại bài</option>
                                {Object.entries(examKindLabels).filter(([kind]) => kind !== 'practice').map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                            </select>
                        </span>
                        <span className={styles.selectWrap}>
                            <select aria-label="Lọc kỳ thi theo trạng thái" value={filter} onChange={event => onFilterChange(event.target.value)} disabled={!sorted.length}>
                                <option value="all">Tất cả trạng thái</option>
                                {Object.entries(states).map(([id, state]) => <option key={id} value={id}>{state.label}</option>)}
                            </select>
                        </span>
                    </div>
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
                view === 'history' ? (
                    <StudentExamEmptyState icon={Clock3} title="Em chưa nộp bài nào.">Bài em đã nộp sẽ hiện ở đây để xem lại.</StudentExamEmptyState>
                ) : exams.length ? (
                    <StudentExamEmptyState icon={CalendarDays} title="Không có bài phù hợp với bộ lọc.">Thử chọn loại bài hoặc trạng thái khác.</StudentExamEmptyState>
                ) : (
                    <StudentExamEmptyState icon={CalendarDays} title="Bạn chưa có kỳ thi được giao.">Khi cô giao bài thi, kỳ thi sẽ hiện ở đây.</StudentExamEmptyState>
                )
            ) : (
                <ul className={`${styles.examList} gap-0! border-t border-[#e3ebf7]`}>
                    {visible.map(exam => <ExamRow key={exam.exam_id} exam={exam} starting={starting} onEnter={onEnter} onReview={onReview} />)}
                </ul>
            )}
        </section>
    )
}

function ExamRow({ exam, starting, onEnter, onReview }: {
    exam: StudentExamListItem; starting: number | null
    onEnter: (examId: number) => void; onReview?: StudentExamListProps['onReview']
}) {
    const [expanded, setExpanded] = useState(false)
    const kind = exam.kind ?? 'exam'
    const isHomework = kind === 'homework'
    const canEnter = exam.state === 'open' || exam.state === 'in_progress' || exam.state === 'lobby'
    const enterLabel = exam.state === 'open' ? (isHomework ? 'Làm bài' : 'Vào thi') : exam.state === 'lobby' ? 'Vào phòng chờ' : 'Tiếp tục'
    const { attempt_id: attemptId } = exam
    const state = states[exam.state]
    const closed = exam.state === 'closed' ? closedExamLabel(exam) : undefined
    const StateIcon = state.icon
    const opensOn = exam.opens_at.slice(0, 10)
    const openDay = opensOn === formatCenterDate(new Date()) ? 'Hôm nay' : formatDayMonth(opensOn)
    const closesAt = isHomework ? exam.homework_due_at ?? exam.closes_at : exam.closes_at
    const closeLabel = `${formatDayMonth(closesAt.slice(0, 10))} · ${closesAt.slice(11, 16)}`
    const detailId = `student-exam-detail-${exam.exam_id}`
    const rowId = `exam-${exam.exam_id}`
    const actionSize = '@min-[61rem]/student-exams:w-full! @min-[61rem]/student-exams:min-h-9!'
    useEffect(() => {
        // Danh sách tải sau khi trình duyệt đã xử lý liên kết từ Trang chủ.
        if (window.location.hash !== '#' + rowId) return
        const row = document.getElementById(rowId)
        row?.focus({ preventScroll: true })
        row?.scrollIntoView({ block: 'nearest' })
    }, [rowId])

    return (
        <li id={rowId} tabIndex={-1}
            className={`${styles.examRow} min-h-[3.8rem]! rounded-none! border-0! border-b! border-[#e3ebf7]! bg-transparent! py-[.65rem]! hover:bg-[#f2f7ff]!`}
            data-state={exam.state} data-active={canEnter || undefined}>
            <span className={`${styles.fileIcon} ${styles.statusIcon} w-[2.15rem]! rounded-[.55rem]! ${statusColors[exam.state]}`} data-color={state.color}><StateIcon aria-hidden="true" /></span>
            <div className={styles.examCopy}>
                <div className={styles.examHeading}>
                    <h3 className={`${styles.examTitle} text-[.95rem]! font-bold! leading-[1.35]! tracking-[-.02em]!`}>{exam.title}</h3>
                    <span className={`${styles.kindBadge} px-[.4rem]! py-[.1rem]! text-[.75rem]! tracking-normal! ${kindColors[kind]}`} data-kind={kind}>{examKindLabels[kind]}{isHomework && exam.homework_week ? ` · Buổi ${exam.homework_week}` : null}</span>
                </div>
                <div className={`${styles.examMeta} mt-[.28rem]! text-[.82rem]! tracking-normal!`}>
                    {isHomework ? (
                        <span><CalendarDays aria-hidden="true" /><time dateTime={closesAt}>Hạn làm {closeLabel}</time></span>
                    ) : <>
                        <span title={formatLocalDateTimeRange(exam.opens_at, exam.closes_at)}><CalendarDays aria-hidden="true" /><time dateTime={exam.opens_at}>{openDay} · {exam.opens_at.slice(11, 16)}</time></span>
                        <span><Clock3 aria-hidden="true" />{exam.duration_minutes} phút</span>
                    </>}
                    {exam.question_count !== undefined && <span><GraduationCap aria-hidden="true" />{exam.question_count} câu</span>}
                </div>
            </div>
            <div className={`${styles.rowActions} @min-[61rem]/student-exams:grid! @min-[61rem]/student-exams:grid-cols-[7rem_7rem]! @min-[61rem]/student-exams:justify-items-end`}>
                <span className={`${styles.badge} text-[.75rem]! tracking-normal! ${closed === 'Quá hạn' ? 'bg-[#ffe6ea]! text-[#a31c36]!' : statusColors[exam.state]}`} data-status={exam.state}>{closed ?? state.label}</span>
                {canEnter ? <button type="button" disabled={starting !== null} onClick={() => onEnter(exam.exam_id)} className={`${styles.enter} ${actionSize} text-[.82rem]!`} aria-describedby={detailId}>
                    <Play size={15} aria-hidden="true" />{starting === exam.exam_id ? 'Đang vào…' : enterLabel}
                </button> : exam.state === 'submitted' && attemptId !== null && onReview ? (
                    <button type="button" className={`${styles.enter} ${actionSize} text-[.82rem]!`} onClick={() => onReview(exam.exam_id, attemptId)}>Xem bài làm</button>
                ) : <button type="button" className={`${styles.detailsButton} ${actionSize} @min-[61rem]/student-exams:flex! @min-[61rem]/student-exams:justify-end @min-[61rem]/student-exams:pe-3 @min-[61rem]/student-exams:me-0!`} aria-label={`Giờ mở và đóng của ${exam.title}`} aria-expanded={expanded} aria-controls={detailId} onClick={() => setExpanded(value => !value)}>
                    <ChevronRight size={20} aria-hidden="true" />
                </button>}
            </div>
            {canEnter ? <p id={detailId} className="sr-only">{isHomework ? 'Hạn làm' : 'Đóng phòng'} {closeLabel}</p> : (
                <p id={detailId} className={styles.examWindow} hidden={!expanded}>{isHomework ? 'Thời gian làm bài' : 'Khung giờ thi'} {formatLocalDateTimeRange(exam.opens_at, exam.closes_at)}</p>
            )}
        </li>
    )
}
