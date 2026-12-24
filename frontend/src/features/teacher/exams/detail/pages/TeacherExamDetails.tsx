'use client'

import { RetryButton } from '../../../../../components/RetryButton'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { BarChart3, Home, MonitorCheck, Settings, Timer, Users } from 'lucide-react'
import { isAxiosError } from 'axios'
import { formatDayMonthYear, formatLocalDateTimeRange } from '../../../../../lib/date'
import { getExamMonitor, type ExamMonitor } from '../../overview/services/publishedExamService'
import { TeacherExamProgress } from '../components/TeacherExamProgress'
import { TeacherExamParticipants } from '../components/TeacherExamParticipants'
import { TeacherExamResults } from '../results/components/TeacherExamResults'
import { TeacherExamSettings } from '../settings/components/TeacherExamSettings'
import { TeacherPublishedExamReview } from '../settings/components/TeacherPublishedExamReview'
import type { ExamStudentFilter } from '../teacherExamStatus'
import styles from '../teacherExamDetailsClasses'
import { teacherReferenceMain } from '../../../../../components/layout/teacher/teacherShellClasses'

const views = [
    { id: 'overview', label: 'Tổng quan', icon: Home },
    { id: 'students', label: 'Học sinh', icon: Users },
    { id: 'results', label: 'Kết quả', icon: BarChart3 },
    { id: 'settings', label: 'Cài đặt', icon: Settings },
] as const

const stateLabels = { open: 'Đang diễn ra', upcoming: 'Sắp tới', ended: 'Đã kết thúc', cancelled: 'Đã hủy' }

function RoomCountdown({ endsAt }: { endsAt: number }) {
    const [now, setNow] = useState(() => performance.now())

    useEffect(() => {
        const timer = window.setInterval(() => {
            const current = performance.now()
            setNow(current)
            if (current >= endsAt) window.clearInterval(timer)
        }, 250)
        return () => window.clearInterval(timer)
    }, [endsAt])

    const seconds = Math.ceil((endsAt - now) / 1000)
    if (seconds <= 0) return null

    const hours = Math.floor(seconds / 3600)
    const minutes = String(Math.floor(seconds / 60) % 60).padStart(2, '0')
    const remainder = String(seconds % 60).padStart(2, '0')

    return (
        <span className={styles.countdown} role="timer">
            <Timer size={16} aria-hidden="true" />
            Phòng đóng sau
            <strong>{hours > 0 ? `${hours}:` : ''}{minutes}:{remainder}</strong>
        </span>
    )
}

export function TeacherExamDetails({ examId, view, studentFilter, settingsStudent, editAnswers }: {
    examId: number; view: (typeof views)[number]['id']; studentFilter: ExamStudentFilter; settingsStudent?: number; editAnswers?: boolean
}) {
    const [data, setData] = useState<(ExamMonitor & { roomEndsAt: number | null }) | null>(null)
    const [error, setError] = useState<'missing' | 'network' | null>(null)
    const [revision, setRevision] = useState(0)
    const live = useLiveRevision(!editAnswers, 'monitor', 'exams', 'integrity', 'classes', 'directory', 'schedule', 'account')
    const refreshMonitor = useRef<() => void>(() => {})

    useEffect(() => {
        refreshMonitor.current()
    }, [live])

    useEffect(() => {
        const controller = new AbortController()
        let pending = false
        let queued = false
        async function refresh() {
            if (document.hidden || controller.signal.aborted) return
            if (pending) {
                queued = true
                return
            }
            pending = true
            try {
                const next = await getExamMonitor(examId, controller.signal)
                if (controller.signal.aborted) return
                const remaining = next.exam?.state === 'open' && next.exam.kind === 'exam'
                    ? Date.parse(next.exam.closes_at) - Date.parse(next.server_now)
                    : 0
                setData(next.exam ? {
                    ...next,
                    roomEndsAt: Number.isFinite(remaining) && remaining > 0 ? performance.now() + remaining : null,
                } : null)
                setError(next.exam ? null : 'missing')
            } catch (failure) {
                if (controller.signal.aborted) return
                const code = isAxiosError(failure) ? failure.response?.status : undefined
                if (code === 403 || code === 404) {
                    setData(null)
                    setError('missing')
                } else {
                    setError('network')
                }
            } finally {
                pending = false
                if (queued) {
                    queued = false
                    void refresh()
                }
            }
        }
        refreshMonitor.current = refresh
        void refresh()
        const timer = window.setInterval(refresh, 15_000)
        document.addEventListener('visibilitychange', refresh)
        return () => {
            controller.abort()
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', refresh)
        }
    }, [examId, revision])

    const exam = data?.exam
    const students = data?.students ?? []
    const schedule = exam?.kind === 'practice' ? 'Tự luyện · Không hạn nộp'
        : exam?.kind === 'homework' ? (exam.homework_week ? `Buổi ${exam.homework_week} · ` : '') +
            (exam.homework_mode === 'fixed'
                ? `Hạn chung ${exam.closes_at.slice(11, 16)} ngày ${formatDayMonthYear(exam.closes_at.slice(0, 10))}`
                : 'Nộp trước buổi học tiếp theo của từng em')
        : exam && formatLocalDateTimeRange(exam.opens_at, exam.closes_at)

    if (editAnswers && exam && !exam.read_only && exam.state !== 'cancelled' && exam.kind !== 'practice') {
        return <TeacherPublishedExamReview key={examId} examId={examId} paperId={exam.paper_id} />
    }

    return (
        <main className={`${teacherReferenceMain} ${styles.page}`}>
            <header className={styles.banner}>
                <nav aria-label="Vị trí trong Phòng thi ảo">
                    <ol className={styles.bannerPath}>
                        <li>
                            <Link href="/teacher-exams" className={styles.bannerLink}>
                                <span className={styles.bannerIcon}><MonitorCheck aria-hidden="true" /></span>
                                Phòng thi ảo
                            </Link>
                        </li>
                        <li className={styles.bannerCurrent} aria-current="page">
                            <span className={styles.bannerSeparator} aria-hidden="true" />
                            <h1>{exam?.title ?? 'Chi tiết kỳ thi'}</h1>
                        </li>
                    </ol>
                </nav>
                {exam && <span className={styles.examState} data-state={exam.state}>{stateLabels[exam.state]}</span>}
                {data?.roomEndsAt != null && <RoomCountdown endsAt={data.roomEndsAt} />}
            </header>
            {exam && <div className={styles.examMeta}>
                <p>
                    {exam.class_names.length > 0 && <>{exam.class_names.join(', ')} <span aria-hidden="true">·</span> </>}
                    {schedule}
                </p>
            </div>}
            {error === 'missing' && <p className={styles.notice} role="alert">Không tìm thấy kỳ thi.</p>}
            {error === 'network' && <div className={styles.notice} role="status">
                {data ? 'Chưa cập nhật được dữ liệu kỳ thi.' : 'Chưa tải được dữ liệu kỳ thi.'}{' '}
                <RetryButton onClick={() => setRevision(value => value + 1)} />
            </div>}
            {!data && !error && <p className={styles.notice} role="status">Đang tải kỳ thi…</p>}
            {exam && <>
                {exam.kind !== 'practice' && <nav className={styles.tabs} aria-label="Các mục của kỳ thi">
                    {views.filter(({ id }) => !exam.read_only || id === 'students' || id === 'overview').map(({ id, label, icon: Icon }) => (
                        <Link key={id} href={id === 'students' ? `/teacher-exams/${examId}` : `/teacher-exams/${examId}?tab=${id}`}
                            aria-current={view === id ? 'page' : undefined} scroll={false}>
                            <Icon aria-hidden="true" />{label}
                        </Link>
                    ))}
                </nav>}
                {exam.kind === 'practice' ? (
                    <TeacherExamSettings examId={examId} exam={exam} students={students}
                        serverNow={data?.server_now ?? ''} onRefresh={() => setRevision(value => value + 1)} />
                ) : view === 'students' || (exam.read_only && view !== 'overview') ? (
                    <TeacherExamParticipants key={studentFilter} examId={examId} students={students} initialFilter={studentFilter}
                        serverNow={data?.server_now ?? ''} readOnly={exam.read_only}
                        answersReleased={Boolean(exam.results_visible_at && data?.server_now && Date.parse(exam.results_visible_at) <= Date.parse(data.server_now))}
                        canExtend={!exam.read_only && exam.state !== 'cancelled'}
                        canRemove={!exam.read_only && exam.state !== 'cancelled'}
                        onRefresh={() => setRevision(value => value + 1)} />
                ) : view === 'results' ? (
                    <TeacherExamResults key={examId} examId={examId} exam={exam} students={students} onRefresh={() => setRevision(value => value + 1)} />
                ) : view === 'overview' ? (
                    <TeacherExamProgress readOnly={exam.read_only} examId={examId} students={students} description={exam.description} />
                ) : (
                    <TeacherExamSettings key={settingsStudent ?? 'settings'} examId={examId} exam={exam} students={students}
                        serverNow={data?.server_now ?? ''} initialStudent={settingsStudent} onRefresh={() => setRevision(value => value + 1)} />
                )}
            </>}
        </main>
    )
}
