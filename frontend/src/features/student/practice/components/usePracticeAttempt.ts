import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useCallback, useEffect, useRef, useState } from 'react'
import { examTiming } from '../../../../components/exams/examTiming'
import type { ExamAnswer, ExamAnswers } from '../../../../components/exams/examPaperTypes'
import type { LoadExamImage } from '../../../../components/exams/ExamQuestionText'
import {
    getStudentPracticeAttempt, loadStudentPracticeImage, loadStudentPracticePdf, practiceError,
    saveStudentPracticeAnswers, submitStudentPractice,
} from '../services/studentPracticeService'
import type { PracticeAttemptState } from '../types/studentPracticeTypes'

const saveDelayMs = 1_500
const retryDelaysMs = [2_000, 5_000, 10_000, 30_000]
const conflictNotice = 'Bài này vừa được lưu ở một tab hoặc thiết bị khác. Đã tải bản mới nhất từ máy chủ.'

/** Kết quả một lần lưu; `conflict` là bản trên máy đã bị thay bằng bản tab/thiết bị khác vừa lưu. */
type SaveOutcome = 'idle' | 'saved' | 'conflict' | 'ended' | 'failed'

function savedAt(serverNow: string) {
    return new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
        .format(new Date(serverNow))
}

/**
 * Một lượt luyện phía trình duyệt: tự lưu (mỗi lúc chỉ một yêu cầu lưu), hết giờ thì tự nộp, nộp bài.
 * Không có giám sát, chuyển thiết bị hay mã biên nhận như phòng thi. Máy chủ giữ giờ: đồng hồ chỉ dùng khoảng còn lại.
 */
export function usePracticeAttempt({ initial, onFinished, onPaperClosed }: {
    initial: PracticeAttemptState
    onFinished: (state: PracticeAttemptState) => void
    onPaperClosed: () => void
}) {
    const attemptId = initial.attempt_id
    const [timing] = useState(() => examTiming(initial.deadline_at, initial.server_now, initial.started_at))
    const [answers, setAnswers] = useState(initial.answers)
    const [status, setStatus] = useState(initial.answers_version > 0 ? 'Đã tải bài đã lưu' : '')
    const [notice, setNotice] = useState('')
    const [error, setError] = useState('')
    const [working, setWorking] = useState(false)
    const [timeUp, setTimeUp] = useState(false)
    // `latest` là bản trên máy, `saved` là bản máy chủ đã nhận; so tham chiếu để biết còn gì chưa gửi.
    const latest = useRef(initial.answers)
    const saved = useRef(initial.answers)
    const version = useRef(initial.answers_version)
    const queue = useRef<Promise<SaveOutcome>>(Promise.resolve('idle'))
    const ended = useRef(false)
    const submitting = useRef(false)
    const saveTimer = useRef<number | undefined>(undefined)
    const retries = useRef(0)
    const conflictPending = useRef(false)
    const mounted = useRef(true)

    const live = useLiveRevision(true, 'draft', 'practice', 'exams', 'personal', 'class_catalog')
    useEffect(() => {
        if (!live) return
        const controller = new AbortController()
        getStudentPracticeAttempt(attemptId, controller.signal).then(state => {
            if (controller.signal.aborted || ended.current || submitting.current) return
            if (state.status !== 'in_progress') {
                ended.current = true
                onFinished(state)
            } else if (state.answers_version > version.current && latest.current === saved.current) {
                latest.current = saved.current = state.answers
                version.current = state.answers_version
                setAnswers(state.answers)
                setStatus('Đã đồng bộ từ tab khác')
            }
        }).catch(reason => {
            if (!controller.signal.aborted && practiceError(reason).detail.code === 'practice_paper_closed') {
                ended.current = true
                onPaperClosed()
            }
        })
        return () => controller.abort()
    }, [live, attemptId, onFinished, onPaperClosed])

    const loadPdf = useCallback((signal: AbortSignal) => loadStudentPracticePdf(attemptId, signal), [attemptId])
    const loadImage = useCallback<LoadExamImage>((reference, signal) =>
        loadStudentPracticeImage(attemptId, reference, signal), [attemptId])

    const takeServerAnswers = useCallback((serverAnswers: ExamAnswers, serverVersion: number) => {
        latest.current = saved.current = serverAnswers
        version.current = serverVersion
        conflictPending.current = true
        setAnswers(serverAnswers)
    }, [])

    /** Lượt đã kết thúc hoặc đề đã đóng ở máy chủ: chuyển sang kết quả hoặc thông báo. Trả false nếu không phải các lỗi đó. */
    const handleEnded = useCallback(async (reason: unknown) => {
        const { status: code, detail } = practiceError(reason)
        if (code !== 410) return false
        ended.current = true
        if (detail.code === 'practice_paper_closed') {
            onPaperClosed()
            return true
        }
        try {
            onFinished(await getStudentPracticeAttempt(attemptId))
        } catch (loadError) {
            if (practiceError(loadError).detail.code === 'practice_paper_closed') onPaperClosed()
            else setError('Lượt luyện đã kết thúc. Tải lại trang để xem kết quả.')
        }
        return true
    }, [attemptId, onFinished, onPaperClosed])

    // Lần thử lại sau lỗi gọi flush qua ref vì flush được tạo sau saveOnce.
    const flushRef = useRef<() => Promise<SaveOutcome>>(() => Promise.resolve('idle'))

    const saveOnce = useCallback(async (): Promise<SaveOutcome> => {
        if (ended.current) return 'ended'
        if (latest.current === saved.current) return 'idle'
        const snapshot = latest.current
        setStatus('Đang lưu…')
        try {
            const result = await saveStudentPracticeAnswers(attemptId, snapshot, version.current)
            saved.current = snapshot
            version.current = result.answers_version
            retries.current = 0
            setStatus(latest.current === snapshot ? `Đã tự động lưu lúc ${savedAt(result.server_now)}` : 'Đang chờ lưu…')
            return 'saved'
        } catch (reason) {
            const { status: code, detail } = practiceError(reason)
            if (code === 409 && detail.code === 'version_conflict' && detail.server_answers && detail.server_version !== undefined) {
                takeServerAnswers(detail.server_answers, detail.server_version)
                setNotice(conflictNotice)
                setStatus('Đã tải bài đã lưu')
                return 'conflict'
            }
            if (await handleEnded(reason)) return 'ended'
            if (code === 422) {
                setStatus('Đáp án chưa hợp lệ nên chưa lưu.')
                return 'failed'
            }
            // Mất mạng hoặc máy chủ lỗi: tự thử lại thưa dần; có mạng lại thì sự kiện `online` gửi ngay.
            const delay = retryDelaysMs[Math.min(retries.current, retryDelaysMs.length - 1)]
            retries.current += 1
            window.clearTimeout(saveTimer.current)
            if (mounted.current) saveTimer.current = window.setTimeout(() => { void flushRef.current() }, delay)
            setStatus('Chưa lưu được, đang thử lại…')
            return 'failed'
        }
    }, [attemptId, handleEnded, takeServerAnswers])

    /** Xếp hàng: lần lưu sau chờ lần trước xong, không bao giờ có hai yêu cầu lưu cùng lúc. */
    const flush = useCallback(() => {
        window.clearTimeout(saveTimer.current)
        queue.current = queue.current.then(saveOnce)
        return queue.current
    }, [saveOnce])

    useEffect(() => { flushRef.current = flush }, [flush])

    /** `fromTimer`: hết giờ tự nộp. Em bấm nộp mà lần lưu cuối gặp bản của tab khác thì dừng để em xem lại trước. */
    const submit = useCallback(async (fromTimer = false) => {
        if (submitting.current || ended.current) return
        submitting.current = true
        setWorking(true)
        setError('')
        try {
            await flush()
            if (ended.current) return
            if (conflictPending.current && !fromTimer && Date.now() < timing.endsAt) {
                conflictPending.current = false
                setNotice(conflictNotice + ' Kiểm tra lại rồi bấm Nộp bài.')
                return
            }
            // Đã lưu đủ thì để máy chủ chấm bản đã lưu; còn phần chưa lưu (mất mạng) thì gửi kèm bài trên máy.
            const unsaved = latest.current !== saved.current
            // Nộp thủ công phải khớp phiên bản đang thấy, kể cả khi tab này không sửa gì.
            const body = unsaved ? { answers: latest.current, version: version.current }
                : fromTimer ? {} : { version: version.current }
            const state = await submitStudentPractice(attemptId, body)
            ended.current = true
            saved.current = latest.current
            onFinished(state)
        } catch (reason) {
            const { status: code, detail } = practiceError(reason)
            if (code === 409 && detail.code === 'version_conflict' && detail.server_answers && detail.server_version !== undefined) {
                takeServerAnswers(detail.server_answers, detail.server_version)
                conflictPending.current = false
                setNotice(conflictNotice + ' Kiểm tra lại rồi bấm Nộp bài.')
            } else if (!await handleEnded(reason)) {
                setError(detail.message && code && code < 500 ? detail.message : 'Chưa nộp được bài. Kiểm tra mạng rồi bấm Nộp lại.')
            }
        } finally {
            submitting.current = false
            setWorking(false)
        }
    }, [attemptId, flush, handleEnded, onFinished, takeServerAnswers, timing.endsAt])

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setTimeUp(true)
            void submit(true)
        }, Math.max(0, timing.endsAt - Date.now()))
        return () => window.clearTimeout(timer)
    }, [submit, timing.endsAt])

    useEffect(() => {
        const sync = () => { void flush() }
        const warn = (event: BeforeUnloadEvent) => {
            if (ended.current || latest.current === saved.current) return
            event.preventDefault()
            event.returnValue = ''
        }
        window.addEventListener('online', sync)
        window.addEventListener('beforeunload', warn)
        return () => {
            window.clearTimeout(saveTimer.current)
            window.removeEventListener('online', sync)
            window.removeEventListener('beforeunload', warn)
        }
    }, [flush])

    // Rời phòng trong ứng dụng (bấm quay lại, chuyển trang) khi còn thay đổi đang chờ lưu: gửi nốt.
    useEffect(() => {
        mounted.current = true
        return () => {
            mounted.current = false
            if (!ended.current && latest.current !== saved.current) void flushRef.current()
        }
    }, [])

    const inputLocked = working || timeUp

    function setAnswer(questionId: string, value?: ExamAnswer) {
        if (inputLocked || ended.current || Date.now() >= timing.endsAt) return
        const next = { ...latest.current }
        if (value === undefined || value === '') delete next[questionId]
        else next[questionId] = value
        latest.current = next
        conflictPending.current = false
        setAnswers(next)
        setNotice('')
        setStatus('Đang chờ lưu…')
        window.clearTimeout(saveTimer.current)
        saveTimer.current = window.setTimeout(() => { void flush() }, saveDelayMs)
    }

    return { answers, timing, status, notice, error, working, timeUp, inputLocked, loadPdf, loadImage, setAnswer, flush, submit }
}
