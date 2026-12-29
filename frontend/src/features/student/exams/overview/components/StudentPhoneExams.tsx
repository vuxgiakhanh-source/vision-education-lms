import { StudentNewLabel, StudentNoticeSummary, studentHighlight } from '../../../../../components/layout/student/StudentPhoneNotices'
import { useEffect, useState } from 'react'
import { CalendarClock, CircleCheck, CircleMinus, Clock, ListChecks, Timer } from 'lucide-react'
import { StudentPhoneBadge, StudentPhoneChips, StudentPhoneMessage, StudentPhoneRow, StudentPhoneSection, phoneCard, phonePrimary, phoneScreen, phoneSoft } from '../../../../../components/layout/student/StudentPhoneParts'
import { formatDayMonth } from '../../../../../lib/date'
import { scoreFormat, scoreTone } from '../../../../../lib/score'
import type { StudentExamListItem, StudentExamListProps } from './StudentExamList'
import { closedExamLabel, examAction, examBadge, examDay, examDeadline, isHomework, pendingExams, timeLeft } from './studentPhoneExamText'
import { useExamScores } from './useExamScores'

const filters = [['all', 'Tất cả'], ['exam', 'Kiểm tra'], ['homework', 'Bài tập'], ['done', 'Đã nộp']] as const
type Filter = (typeof filters)[number][0]

const matches = (exam: StudentExamListItem, filter: Filter) => filter === 'all' || filter === 'done' || isHomework(exam) === (filter === 'homework')

function StudentPendingCard({ exam, starting, onEnter }: {
    exam: ReturnType<typeof pendingExams<StudentExamListItem>>[number]
    starting: number | null
    onEnter: (examId: number) => void
}) {
    const homework = isHomework(exam)
    const waiting = exam.state === 'upcoming' || exam.state === 'lobby'
    const due = examDeadline(exam)
    const badge = examBadge(exam.state)
    const action = examAction(exam)
    const time = waiting ? `${exam.opens_at.slice(11, 16)}, ${homework ? formatDayMonth(exam.opens_at.slice(0, 10)) : exam.duration_minutes + ' phút'}`
        : `${homework ? 'Hạn' : 'Đóng'} ${due.slice(11, 16)}, ${formatDayMonth(due.slice(0, 10))}`
    return (
        <li id={`exam-${exam.exam_id}`} tabIndex={-1} className={phoneCard + ' p-4' + studentHighlight}>
            <div className="mb-[9px] flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <StudentPhoneBadge tone={badge.tone}>{badge.label}</StudentPhoneBadge>
                    <StudentNewLabel matches={item => item.href === `/student-exams#exam-${exam.exam_id}`} />
                </div>
                <span className="text-[12.5px] text-[#566d89]">{waiting ? examDay(exam.opens_at) : timeLeft(due)}</span>
            </div>
            <h3 className="text-[16px] leading-[1.35] font-bold wrap-anywhere">{exam.title}</h3>
            <p className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[#566d89] [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5">
                {exam.question_count !== undefined ? <span><ListChecks size={16} aria-hidden="true" />{exam.question_count} câu</span>
                    : <span><ListChecks size={16} aria-hidden="true" />{homework ? `Bài tập${exam.homework_week ? ` buổi ${exam.homework_week}` : ''}` : 'Kiểm tra'}</span>}
                <span><Clock size={16} aria-hidden="true" />{time}</span>
                {/* Đồng hồ chạy ngay khi bấm vào bài, nên em phải biết trước được làm bao lâu. */}
                {(!waiting || homework) && exam.duration_minutes && <span><Timer size={16} aria-hidden="true" />Làm trong {exam.duration_minutes} phút</span>}
            </p>
            {action && <button type="button" className={(exam.state === 'lobby' ? phoneSoft : phonePrimary) + ' mt-3.5'} disabled={starting !== null} onClick={() => onEnter(exam.exam_id)}>
                {starting === exam.exam_id ? 'Đang vào…' : action}
            </button>}
        </li>
    )
}

export function StudentPhoneExams({ exams, starting, startError, onEnter, onReview, onReload, view }: StudentExamListProps & { view: 'exams' | 'history' }) {
    const [chosen, setFilter] = useState<Filter>('all')
    const { attempts, graded } = useExamScores()
    const filter = view === 'history' ? 'done' : chosen
    const loaded = Array.isArray(exams) ? exams : undefined
    const pending = loaded && filter !== 'done' ? pendingExams(loaded).filter(exam => matches(exam, filter)) : []
    // Đã nộp và Lịch sử chỉ có bài em đã nộp; các mục khác có thêm bài đã đóng.
    const withClosed = filter !== 'done'
    const done = loaded?.filter(exam => (exam.state === 'submitted' || (withClosed && exam.state === 'closed')) && matches(exam, filter))
        .toSorted((first, second) => second.opens_at.localeCompare(first.opens_at)) ?? []
    const shown = filter === 'done' ? done : done.slice(0, 5)
    const ready = loaded !== undefined

    useEffect(() => {
        // Danh sách tải sau khi trình duyệt đã xử lý liên kết từ Trang chủ.
        if (!ready || !window.location.hash.startsWith('#exam-')) return
        const card = document.getElementById(window.location.hash.slice(1))
        card?.focus({ preventScroll: true })
        card?.scrollIntoView({ block: 'center' })
    }, [ready])

    function doneRow(exam: StudentExamListItem) {
        const submitted = exam.state === 'submitted'
        const attemptId = exam.attempt_id
        const score = graded.find(item => item.attempt_id === attemptId)
        const submittedAt = attempts.find(item => item.attempt_id === attemptId)?.submitted_at
        return <StudentPhoneRow key={exam.exam_id} icon={submitted ? CircleCheck : CircleMinus} tone={submitted ? 'green' : 'gray'} title={exam.title}
            label={<StudentNewLabel matches={item => item.href === `/student-exams#exam-${exam.exam_id}`} />}
            note={submitted ? submittedAt ? 'Nộp ' + formatDayMonth(submittedAt.slice(0, 10)) : 'Đã nộp' : 'Đóng ' + formatDayMonth(examDeadline(exam).slice(0, 10))}
            onClick={submitted && attemptId !== null && onReview ? () => onReview(exam.exam_id, attemptId) : undefined}
            end={score ? <b className={'text-[18px] tabular-nums ' + scoreTone(score.value)}>{scoreFormat.format(score.value)}</b>
                : <StudentPhoneBadge tone={!submitted && closedExamLabel(exam) === 'Quá hạn' ? 'red' : 'gray'}>{submitted ? 'Chưa có điểm' : closedExamLabel(exam)}</StudentPhoneBadge>} />
    }

    return (
        <div className={phoneScreen}>
            {view === 'exams' && <div className="mb-3.5"><StudentPhoneChips label="Lọc bài được giao" value={chosen} options={filters} onChange={setFilter} /></div>}
            {startError && view === 'exams' && <p role="alert" className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-[14px] text-rose-800">{startError}</p>}
            {exams === 'loading' ? <StudentPhoneMessage>Đang tải kỳ thi…</StudentPhoneMessage>
                : exams === 'failed' ? <StudentPhoneMessage alert>Không tải được danh sách kỳ thi.<button type="button" className={phoneSoft + ' mt-3'} onClick={onReload}>Thử lại</button></StudentPhoneMessage>
                : <>
                    {view === 'exams' && <StudentNoticeSummary matches={item =>
                        !loaded?.some(exam => item.href === `/student-exams#exam-${exam.exam_id}`)
                    } />}
                    {pending.length > 0 && <ul className="grid gap-3" aria-label="Bài đang chờ em">
                        {pending.map(exam => <StudentPendingCard key={exam.exam_id} exam={exam} starting={starting} onEnter={onEnter} />)}
                    </ul>}
                    {!pending.length && filter !== 'done' && <StudentPhoneMessage>
                        <CalendarClock size={26} strokeWidth={1.6} className="mx-auto mb-2 text-[#8eabd3]" aria-hidden="true" />
                        {filter === 'exam' ? 'Chưa có bài kiểm tra đang chờ em.' : filter === 'homework' ? 'Chưa có bài tập đang chờ em.' : 'Chưa có bài nào đang chờ em.'}
                    </StudentPhoneMessage>}
                    {!done.length && filter === 'done' && <StudentPhoneMessage>Em chưa nộp bài nào. Bài đã nộp sẽ hiện ở đây để xem lại.</StudentPhoneMessage>}
                    {shown.length > 0 && <StudentPhoneSection title={view === 'exams' && filter === 'done' ? 'Đã nộp' : 'Đã xong'}
                        action={shown.length < done.length && filter === 'all' ? { label: 'Xem tất cả', onClick: () => setFilter('done') } : undefined}>
                        <ul className={phoneCard}>{shown.map(doneRow)}</ul>
                    </StudentPhoneSection>}
                </>}
        </div>
    )
}
