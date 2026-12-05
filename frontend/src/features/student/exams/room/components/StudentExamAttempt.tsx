'use client'

import { isAxiosError } from 'axios'
import { ArrowLeft, ArrowRight, Bookmark, CheckCircle2, FileText, GraduationCap, Grid2X2, Maximize, Send, Timer, Trash2 } from 'lucide-react'
import Image from 'next/image'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import logo from '../../../../../assets/images/logo.webp'
import { ExamAnswerFields } from '../../../../../components/exams/ExamAnswerFields'
import { ExamPdf } from '../../../../../components/exams/ExamPdf'
import { ExamQuestionText, type LoadExamImage } from '../../../../../components/exams/ExamQuestionText'
import type { ExamScore } from '../../../../../components/exams/examPaperTypes'
import { isFullscreen, isFullscreenSupported, subscribeFullscreen } from '../integrity/fullscreen'
import type { IntegrityCounters } from '../integrity/integrityTracker'
import { useExamIntegrity } from '../integrity/useExamIntegrity'
import { StudentExamIntegrityBanner } from '../integrity/StudentExamIntegrityBanner'
import {
    loadStudentAttemptTiming, loadStudentExamImage, loadStudentExamPdf, loadStudentExamReview, saveStudentAnswers,
    submitStudentAnswers, takeOverStudentAttempt,
} from '../services/studentExamRoomService'
import { writeStudentAttemptDraft, type StudentAttemptDraft } from '../services/studentAttemptDraft'
import type { AttemptTiming, StartedExam, StudentAnswer, StudentAnswers, StudentQuestion } from '../types/studentExamRoomTypes'
import { studentExamQuestions } from './studentExamQuestions'
import { formatExamScore } from '../../../../../lib/score'
import styles from './StudentExamAttempt.module.css'

const saveIntervalMs = 15_000

function examTiming(deadline: string, serverNow: string, startedAt: string) {
    const end = Date.parse(deadline)
    const remaining = end - Date.parse(serverNow)
    const total = end - Date.parse(startedAt)
    return {
        deadlineAt: end,
        endsAt: Date.now() + Math.max(0, Number.isFinite(remaining) ? remaining : 0),
        totalMs: Number.isFinite(total) && total > 0 ? total : 1,
    }
}

function ExamTimer({ endsAt, totalMs }: ReturnType<typeof examTiming>) {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 250)
        return () => window.clearInterval(timer)
    }, [])
    const remaining = Math.max(0, endsAt - now)
    const seconds = Math.ceil(remaining / 1000)
    const urgent = seconds <= 60 || undefined
    return <>
        <span className={styles.timer} data-urgent={urgent} role="timer" aria-label="Thời gian còn lại">
            <Timer aria-hidden="true" />{String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}
        </span>
        <progress className={styles.topProgress} data-urgent={urgent} max={totalMs}
            value={Math.min(remaining, totalMs)} aria-label="Thời gian còn lại của lượt thi" />
    </>
}

function complete(question: StudentQuestion, answer?: StudentAnswer) {
    if (question.type === 'true_false') {
        const labels = question.statements ?? ['a', 'b', 'c', 'd']
        return answer != null && typeof answer === 'object' && labels.every(label => typeof answer[label] === 'boolean')
    }
    return typeof answer === 'string' && Boolean(answer.trim())
}

function requestError(error: unknown, fallback: string) {
    const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
    if (typeof detail === 'string') return detail
    if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') return detail.message
    return fallback
}

export function StudentExamAttempt({ started, examId, draftKey, restoredDraft, onBack, onReview, onResumeFullscreen }: {
    started: StartedExam
    examId: number
    draftKey: string
    restoredDraft: StudentAttemptDraft | null
    onBack: () => void
    onReview: () => void
    onResumeFullscreen: () => Promise<boolean>
}) {
    const [answers, setAnswers] = useState(restoredDraft?.answers ?? started.answers)
    const startedAt = started.started_at ?? started.server_now
    const [timing, setTiming] = useState(() => examTiming(started.deadline_at, started.server_now, startedAt))
    const latestDeadline = useRef(Date.parse(started.deadline_at))
    const [questionIndex, setQuestionIndex] = useState(0)
    const [marked, setMarked] = useState<Set<string>>(() => new Set())
    const [receipt, setReceipt] = useState(started.receipt_code)
    const [receivedLate, setReceivedLate] = useState(false)
    const [score, setScore] = useState<ExamScore | null>(null)
    const [status, setStatus] = useState(restoredDraft
        ? 'Khôi phục từ bản lưu tạm, chờ đồng bộ.'
        : started.answers_version > 0 ? 'Đã tải bài đã lưu' : '')
    const [error, setError] = useState('')
    const [working, setWorking] = useState(false)
    const [locked, setLocked] = useState(false)
    const [retrySubmit, setRetrySubmit] = useState(false)
    const [expiredDeadline, setExpiredDeadline] = useState<number | null>(null)
    const [canWrite, setCanWrite] = useState(started.write_epoch !== null && !started.takeover_required)
    const [fullscreenError, setFullscreenError] = useState(false)
    const fullscreen = useSyncExternalStore(subscribeFullscreen, isFullscreen, () => false)
    const deadlineReached = expiredDeadline === timing.deadlineAt
    const attemptEnded = receipt !== null || started.status !== 'in_progress' || deadlineReached
    // Máy không hỗ trợ toàn màn hình (iPhone Safari) thì không khóa màn làm bài.
    const fullscreenPaused = !fullscreen && !attemptEnded && isFullscreenSupported()
    const [integrityCounters, setIntegrityCounters] = useState(started.integrity)
    const latest = useRef(restoredDraft?.answers ?? started.answers)
    const saved = useRef(started.answers)
    const savedProgress = useRef<IntegrityCounters | undefined>(started.integrity)
    const auth = useRef({ token: started.attempt_token, epoch: started.write_epoch, version: started.answers_version })
    const saveTask = useRef<Promise<void> | null>(null)
    const saveClosedAt = useRef<number | null>(null)
    const finalSave = useRef<Promise<void> | null>(null)
    const pendingSave = useRef<StudentAnswers | null>(restoredDraft?.sent ?? null)
    const draftClosed = useRef(false)
    const pendingSubmit = useRef<{ key: string; answers: StudentAnswers } | null>(null)
    const submitting = useRef(false)
    const dialog = useRef<HTMLDialogElement>(null)
    const fullscreenButton = useRef<HTMLButtonElement>(null)
    const questionHeading = useRef<HTMLHeadingElement>(null)
    const { attempt_id: attemptId } = started
    const getAttemptToken = useCallback(() => auth.current.token, [])
    const integrity = useExamIntegrity({
        attemptId, getAttemptToken, serverCounters: integrityCounters,
        enabled: !attemptEnded && canWrite && !locked,
    })
    const { getProgress } = integrity
    const loadImage = useCallback<LoadExamImage>((reference, signal) =>
        loadStudentExamImage(attemptId, auth.current.token, reference, signal), [attemptId])
    const loadPdf = useCallback((signal: AbortSignal) =>
        loadStudentExamPdf(attemptId, auth.current.token, signal), [attemptId])
    const questionEntries = studentExamQuestions(started.paper)
    const questions = questionEntries.map(item => item.question)
    const question = questions[questionIndex]
    const answered = questions.filter(item => complete(item, answers[item.id])).length
    const lockedInput = !canWrite || working || locked || retrySubmit || attemptEnded
    const confirmedSave = status.startsWith('Đã')
    const formattedScore = score && formatExamScore(score)

    useEffect(() => {
        if (!fullscreenPaused) return
        dialog.current?.close()
        fullscreenButton.current?.focus()
    }, [fullscreenPaused])

    const persistDraft = useCallback(() => {
        const { epoch, version } = auth.current
        if (draftClosed.current || epoch === null) return false
        return writeStudentAttemptDraft(draftKey, latest.current === saved.current ? null : {
            epoch, version, answers: latest.current, sent: pendingSave.current,
        })
    }, [draftKey])

    const clearDraft = useCallback(() => {
        draftClosed.current = true
        writeStudentAttemptDraft(draftKey, null)
    }, [draftKey])

    const applyTiming = useCallback((response: AttemptTiming) => {
        const deadline = Date.parse(response.deadline_at)
        if (!Number.isFinite(deadline) || deadline < latestDeadline.current) return
        if (response.attempt_token) auth.current.token = response.attempt_token
        if (deadline === latestDeadline.current) return
        latestDeadline.current = deadline
        setTiming(examTiming(response.deadline_at, response.server_now, startedAt))
    }, [startedAt])

    const flush = useCallback(() => {
        if (saveTask.current) return saveTask.current
        const { epoch, token, version } = auth.current
        const progress = getProgress()
        const progressChanged = Object.entries(progress).some(([key, value]) =>
            value !== (savedProgress.current?.[key as keyof IntegrityCounters] ?? 0))
        if (epoch === null || saveClosedAt.current === timing.deadlineAt || pendingSubmit.current
            || latest.current === saved.current && !pendingSave.current && !progressChanged) {
            return Promise.resolve()
        }
        const snapshot = pendingSave.current ?? latest.current
        pendingSave.current = snapshot
        persistDraft()
        setStatus('Đang lưu…')
        const request = saveStudentAnswers(attemptId, token, epoch, version, snapshot, progress).then(result => {
            pendingSave.current = null
            saved.current = snapshot
            savedProgress.current = progress
            auth.current.version = result.answers_version
            persistDraft()
            applyTiming(result)
            const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
                .format(new Date(result.server_now))
            setStatus(latest.current === snapshot ? `Đã tự động lưu lúc ${time}` : 'Đang chờ lưu…')
        }).catch(reason => {
            const code = isAxiosError(reason) ? reason.response?.status : undefined
            if (code === 410 && Date.now() >= timing.endsAt) {
                // Lưu nháp đã đóng, nhưng vẫn có thể gửi bản trên máy qua API nộp bài.
                saveClosedAt.current = timing.deadlineAt
                setStatus('Bài chưa đồng bộ')
                return
            }
            if (code && code < 500) {
                auth.current.epoch = null
                setLocked(true)
                setError(requestError(reason, 'Chưa lưu được bài. Hãy mở lại phòng thi để tiếp tục.'))
            }
            setStatus('Bài chưa đồng bộ')
        }).finally(() => { saveTask.current = null })
        saveTask.current = request
        return request
    }, [applyTiming, attemptId, getProgress, persistDraft, timing.deadlineAt, timing.endsAt])

    useEffect(() => {
        if (receipt !== null || started.status !== 'in_progress') return
        const controller = new AbortController()
        const interval = 5_000 + (attemptId % 30) * 100
        let timer: number
        let pending = false
        let stopped = false

        async function refreshTiming() {
            if (pending || stopped || document.hidden || !navigator.onLine) return
            window.clearTimeout(timer)
            pending = true
            try {
                const response = await loadStudentAttemptTiming(attemptId, auth.current.token, controller.signal)
                if (!controller.signal.aborted) applyTiming(response)
            } catch (reason) {
                const status = isAxiosError(reason) ? reason.response?.status : undefined
                stopped = status === 401 || status === 403
            } finally {
                pending = false
                if (!controller.signal.aborted && !stopped) timer = window.setTimeout(refreshTiming, interval)
            }
        }

        timer = window.setTimeout(refreshTiming, interval)
        window.addEventListener('online', refreshTiming)
        document.addEventListener('visibilitychange', refreshTiming)
        return () => {
            controller.abort()
            window.clearTimeout(timer)
            window.removeEventListener('online', refreshTiming)
            document.removeEventListener('visibilitychange', refreshTiming)
        }
    }, [applyTiming, attemptId, receipt, started.status])

    useEffect(() => {
        if (receipt !== null || started.status !== 'in_progress') return
        const { endsAt, deadlineAt } = timing
        function closeWhenDue() {
            if (Date.now() < endsAt) return
            dialog.current?.close()
            if (expiredDeadline === deadlineAt) return
            setExpiredDeadline(deadlineAt)
            // Sau giới hạn chỉnh bài, bộ đệm phía máy chủ vẫn cho đồng bộ bản cuối.
            if (canWrite && !locked && navigator.onLine) finalSave.current = flush().then(flush)
        }
        const timer = window.setTimeout(closeWhenDue, Math.max(0, endsAt - Date.now()))
        window.addEventListener('focus', closeWhenDue)
        document.addEventListener('visibilitychange', closeWhenDue)
        return () => {
            window.clearTimeout(timer)
            window.removeEventListener('focus', closeWhenDue)
            document.removeEventListener('visibilitychange', closeWhenDue)
        }
    }, [canWrite, expiredDeadline, flush, locked, receipt, started.status, timing])

    useEffect(() => {
        if (score || working || retrySubmit || (!deadlineReached && started.status === 'in_progress')) return
        const controller = new AbortController()
        let timer: number | undefined
        async function checkResult() {
            await (finalSave.current ?? saveTask.current)
            if (controller.signal.aborted) return
            if (latest.current !== saved.current || pendingSave.current) {
                // Hết giờ khi còn đáp án chưa gửi (thường do mất mạng): để em nộp bản trên máy. Quá ân hạn thì máy chủ
                // giữ làm bản nộp muộn cho cô duyệt, không thay bài đã chốt.
                setStatus('Còn đáp án chưa gửi lên máy chủ. Khi có mạng, bấm Nộp lại để gửi.')
                setRetrySubmit(true)
                return
            }
            try {
                const result = await loadStudentExamReview(examId, attemptId, false, controller.signal)
                if (controller.signal.aborted) return
                if (latest.current === saved.current && !pendingSave.current) clearDraft()
                setScore(result)
                setReceipt(result.receipt_code)
            } catch (error) {
                if (!controller.signal.aborted && (!isAxiosError(error) || !error.response || error.response.status === 404 || error.response.status >= 500)) {
                    timer = window.setTimeout(checkResult, 5_000)
                }
            }
        }
        void checkResult()
        return () => {
            controller.abort()
            window.clearTimeout(timer)
        }
    }, [attemptId, clearDraft, deadlineReached, examId, retrySubmit, score, started.status, working])

    useEffect(() => {
        if (receipt || started.status !== 'in_progress') return
        // Sau giờ nộp, lưu nháp bị từ chối và khóa lượt; phần chưa gửi đi theo đường Nộp lại.
        const sync = () => { if (canWrite && !locked && !deadlineReached && navigator.onLine) void flush() }
        if (restoredDraft) sync()
        const timer = window.setInterval(sync, saveIntervalMs)
        const warn = (event: BeforeUnloadEvent) => {
            if (latest.current === saved.current && !pendingSubmit.current) return
            event.preventDefault()
        }
        window.addEventListener('online', sync)
        window.addEventListener('beforeunload', warn)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener('online', sync)
            window.removeEventListener('beforeunload', warn)
        }
    }, [canWrite, deadlineReached, flush, locked, receipt, restoredDraft, started.status])

    function edit(value?: StudentAnswer) {
        if (!question || lockedInput || Date.now() >= timing.endsAt) return
        const next = { ...latest.current }
        if (value === undefined || value === '') delete next[question.id]
        else next[question.id] = value
        latest.current = next
        setAnswers(next)
        setStatus(persistDraft() ? 'Lưu tạm trên thiết bị, chờ đồng bộ.' : 'Chưa lưu được trên thiết bị, chờ đồng bộ.')
    }

    function goTo(index: number) {
        setQuestionIndex(index)
        requestAnimationFrame(() => questionHeading.current?.focus())
    }

    async function changeDevice() {
        if (working) return
        setWorking(true)
        setError('')
        try {
            const response = await takeOverStudentAttempt(attemptId, auth.current.token)
            auth.current.epoch = response.write_epoch
            auth.current.version = response.answers_version
            latest.current = saved.current = response.answers
            pendingSave.current = null
            writeStudentAttemptDraft(draftKey, null)
            setAnswers(response.answers)
            applyTiming(response)
            setCanWrite(response.write_epoch !== null && !response.takeover_required)
            savedProgress.current = response.integrity
            setIntegrityCounters(response.integrity)
            setReceipt(response.receipt_code)
        } catch (reason) {
            setError(requestError(reason, 'Chưa chuyển được lượt thi sang thiết bị này.'))
        } finally {
            setWorking(false)
        }
    }

    async function submit() {
        if (working || submitting.current || auth.current.epoch === null) return
        submitting.current = true
        dialog.current?.close()
        setWorking(true)
        setError('')
        const request = pendingSubmit.current ?? { key: crypto.randomUUID(), answers: latest.current }
        pendingSubmit.current = request
        try {
            await saveTask.current
            const { token, epoch } = auth.current
            if (epoch === null) {
                pendingSubmit.current = null
                return
            }
            const result = await submitStudentAnswers(attemptId, token, epoch, request.key, request.answers)
            clearDraft()
            pendingSubmit.current = null
            setRetrySubmit(false)
            saved.current = request.answers
            setReceipt(result.receipt_code)
            setScore(result)
            setReceivedLate(result.late)
        } catch (reason) {
            const code = isAxiosError(reason) ? reason.response?.status : undefined
            if (code === 401 || code === 403) {
                auth.current.epoch = null
                setLocked(true)
                setError('Phiên làm bài đã hết hạn nên không gửi được bài nữa.')
            } else {
                if (deadlineReached && (code === 409 || code === 410 || code === 422)) setLocked(true)
                setError(requestError(reason, 'Chưa xác nhận được bài đã nộp. Bấm Nộp lại để gửi lại bài.'))
            }
            if (code && code < 500) pendingSubmit.current = null
            setRetrySubmit(Boolean(pendingSubmit.current))
        } finally {
            submitting.current = false
            setWorking(false)
        }
    }

    return (
        <section className={styles.room} data-student-exam-active data-fullscreen-paused={fullscreenPaused || undefined}>
            {fullscreenPaused && (
                <section className={styles.fullscreenNotice} aria-labelledby="student-exam-fullscreen">
                    <Maximize aria-hidden="true" />
                    <h1 id="student-exam-fullscreen">Bật toàn màn hình để làm tiếp</h1>
                    <p>Đồng hồ vẫn chạy trong lúc bạn bật lại toàn màn hình.</p>
                    {fullscreenError && <p role="alert">Trình duyệt chưa bật được toàn màn hình. Hãy thử lại.</p>}
                    <button ref={fullscreenButton} type="button" className={styles.primary} onClick={async () => {
                        setFullscreenError(false)
                        setFullscreenError(!await onResumeFullscreen())
                    }}>
                        Tiếp tục toàn màn hình
                    </button>
                </section>
            )}
            <header className={styles.topbar}>
                <div className={styles.brand}><Image src={logo} alt="" /><span>Vision<br />Education</span></div>
                <div className={styles.identity}>
                    <h1>{started.paper.title}</h1>
                    <div className={styles.badges}>
                        <span><GraduationCap aria-hidden="true" />Toán</span>
                        <span><FileText aria-hidden="true" />{questions.length} câu</span>
                    </div>
                </div>
                {!attemptEnded && (
                    <div className={styles.topActions}>
                        <span className={styles.saveStatus} data-confirmed={confirmedSave || undefined} role="status">
                            {confirmedSave && <CheckCircle2 aria-hidden="true" />}{status}
                        </span>
                        <ExamTimer {...timing} />
                        <button type="button" className={styles.primary} disabled={!canWrite || working || !questions.length || locked}
                            onClick={() => retrySubmit ? void submit() : dialog.current?.showModal()}>
                            <Send aria-hidden="true" />{working ? 'Đang xử lý…' : retrySubmit ? 'Nộp lại' : 'Nộp bài'}
                        </button>
                    </div>
                )}
            </header>
            {error && <p className={styles.error} role="alert">{error}</p>}
            {!attemptEnded && canWrite && <StudentExamIntegrityBanner {...integrity} />}
            {!attemptEnded && !canWrite && started.takeover_required && (
                <div className={styles.deviceNotice}>
                    <span>Lượt thi đang mở trên thiết bị khác.</span>
                    <button type="button" className={styles.secondary} disabled={working} onClick={() => void changeDevice()}>Tiếp tục trên thiết bị này</button>
                </div>
            )}
            {attemptEnded ? (
                <section className={styles.receipt}>
                    {receipt && <CheckCircle2 aria-hidden="true" />}
                    <h2>{receipt ? 'Đã nhận bài thi' : deadlineReached ? 'Đã hết giờ làm bài' : 'Lượt thi đã kết thúc'}</h2>
                    {deadlineReached && !receipt && !retrySubmit && <p>Hệ thống sẽ chốt theo đáp án đã lưu.</p>}
                    {receipt && receivedLate && <p>Hệ thống đã nhận bản đến sau hạn.</p>}
                    {!receipt && status && <p>{status}</p>}
                    {formattedScore && <p role="status">Điểm <strong>{formattedScore}</strong></p>}
                    <div className="flex flex-wrap justify-center gap-2">
                        {retrySubmit && !receipt && <button type="button" className={styles.primary} disabled={working || locked} onClick={() => void submit()}>Nộp lại</button>}
                        {receipt && <button type="button" className={styles.primary} onClick={onReview}>Xem bài làm</button>}
                        <button type="button" className={styles.secondary} disabled={working || status === 'Đang lưu…'} onClick={onBack}>Về danh sách</button>
                    </div>
                </section>
            ) : (
                <>
                    <div className={styles.workspace}>
                        <section className={styles.questionPanel} aria-labelledby="student-exam-question">
                            <header className={styles.questionHeader}>
                                <h2 ref={questionHeading} id="student-exam-question" tabIndex={-1}>
                                    {question ? <>
                                        <strong>{questionEntries[questionIndex].label}</strong>
                                        {questionEntries[questionIndex].usesPrintedNumbers ? ` · ${questions.length} câu` : ` / ${questions.length}`}
                                    </> : 'Đề thi'}
                                </h2>
                                {question && <button type="button" className={styles.iconButton} aria-label="Đánh dấu câu này"
                                    aria-pressed={marked.has(question.id)} onClick={() => setMarked(previous => {
                                        const next = new Set(previous)
                                        if (next.has(question.id)) next.delete(question.id)
                                        else next.add(question.id)
                                        return next
                                    })}><Bookmark aria-hidden="true" /></button>}
                            </header>
                            {started.paper.kind === 'pdf' && started.paper.has_file &&
                                <div className={styles.pdf}><ExamPdf loadPdf={loadPdf} allowExternal={false} /></div>}
                            {!question && <p className={styles.questionBody}>Kỳ thi chưa có phiếu trả lời.</p>}
                            {question && <div className={styles.questionBody}>
                                {started.paper.kind === 'structured' &&
                                    <div className={styles.stem}><ExamQuestionText blocks={question.content?.stem} edit={question.content?.edits.stem} loadImage={loadImage} /></div>}
                                <ExamAnswerFields key={question.id} question={question} answer={answers[question.id]} disabled={lockedInput} onAnswer={edit} loadImage={loadImage} />
                            </div>}
                        </section>
                        <aside className={styles.questionList} aria-labelledby="student-exam-list">
                            <h2 id="student-exam-list"><Grid2X2 aria-hidden="true" />Danh sách câu hỏi</h2>
                            <div className={styles.legend}><span>Đã làm ({answered})</span><span>Chưa làm ({questions.length - answered})</span>
                                <span><Bookmark aria-hidden="true" />Đã đánh dấu ({marked.size})</span></div>
                            <div className={styles.grid}>
                                {questionEntries.map(({ question: item, label, shortLabel }, index) => (
                                    <button key={item.id} type="button" aria-current={index === questionIndex ? 'step' : undefined}
                                        aria-label={`${label}${complete(item, answers[item.id]) ? ', đã làm' : ''}${marked.has(item.id) ? ', đã đánh dấu' : ''}`}
                                        data-answered={complete(item, answers[item.id]) || undefined} onClick={() => goTo(index)}>
                                        {shortLabel}{marked.has(item.id) && <Bookmark aria-hidden="true" />}
                                    </button>
                                ))}
                            </div>
                            <div className={styles.progress}>
                                <div><strong>Tiến độ làm bài</strong><strong>{answered} / {questions.length} câu</strong></div>
                                <progress value={answered} max={Math.max(1, questions.length)} aria-label="Tiến độ làm bài" />
                            </div>
                        </aside>
                    </div>
                    <footer className={styles.footer}>
                        <div className={styles.footerActions}>
                            <button type="button" className={styles.textButton} disabled={!question || answers[question.id] === undefined || lockedInput} onClick={() => edit()}>
                                <Trash2 aria-hidden="true" />Xóa lựa chọn
                            </button>
                        </div>
                        <div className={styles.footerActions}>
                            <button type="button" className={styles.secondary} disabled={questionIndex === 0} onClick={() => goTo(questionIndex - 1)}>
                                <ArrowLeft aria-hidden="true" />Câu trước
                            </button>
                            <button type="button" className={styles.primary} disabled={questionIndex + 1 >= questions.length} onClick={() => goTo(questionIndex + 1)}>
                                Câu tiếp theo<ArrowRight aria-hidden="true" />
                            </button>
                        </div>
                    </footer>
                </>
            )}
            <dialog ref={dialog} className={styles.confirm} aria-labelledby="student-exam-submit-title">
                <h2 id="student-exam-submit-title">Nộp bài thi?</h2>
                <p>Bạn đã làm {answered}/{questions.length} câu. Sau khi nộp, bạn không thể sửa đáp án.</p>
                <div>
                    <button type="button" className={styles.secondary} autoFocus onClick={() => dialog.current?.close()}>Làm tiếp</button>
                    <button type="button" className={styles.primary} disabled={working || attemptEnded || locked || !canWrite} onClick={() => void submit()}>Xác nhận nộp</button>
                </div>
            </dialog>
        </section>
    )
}
