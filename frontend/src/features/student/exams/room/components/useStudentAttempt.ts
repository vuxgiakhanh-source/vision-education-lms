import { isAxiosError } from 'axios'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import type { LoadExamImage } from '../../../../../components/exams/ExamQuestionText'
import type { ExamScore } from '../../../../../components/exams/examPaperTypes'
import type { IntegrityCounters } from '../integrity/integrityTracker'
import { useExamIntegrity } from '../integrity/useExamIntegrity'
import { writeStudentAttemptDraft, type StudentAttemptDraft } from '../services/studentAttemptDraft'
import {
    createExamClientId, ExamIdUnavailable, loadStudentExamImage, loadStudentExamPdf, loadStudentExamReview, saveStudentAnswers, submitStudentAnswers,
    takeOverStudentAttempt,
} from '../services/studentExamRoomService'
import type { StartedExam, StudentAnswer, StudentAnswers } from '../types/studentExamRoomTypes'
import { useAttemptTiming } from './useAttemptTiming'
import { useLiveRevision } from '../../../../../lib/useLiveRevision'
import { getExamScores } from '../../overview/services/studentExamStatisticsService'

const saveIntervalMs = 15_000
type SaveStatus = {
    phase: 'idle' | 'pending' | 'saving' | 'saved' | 'failed' | 'notice'
    text: string
}

function requestError(error: unknown, fallback: string) {
    const detail: unknown = isAxiosError(error) ? error.response?.data?.detail : undefined
    if (typeof detail === 'string') return detail
    if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') return detail.message
    return fallback
}

/**
 * Vòng đời một lượt thi phía máy em: bản nháp trên thiết bị, tự lưu lên máy chủ, hết giờ, nộp và nộp lại,
 * chuyển thiết bị. Màn làm bài chỉ lo hiển thị và chọn câu.
 */
export function useStudentAttempt({ started, examId, draftKey, restoredDraft }: {
    started: StartedExam
    examId: number
    draftKey: string
    restoredDraft: StudentAttemptDraft | null
}) {
    const { attempt_id: attemptId } = started
    const auth = useRef<{ token: string; epoch: number | null; version: number }>({ token: started.attempt_token, epoch: started.write_epoch, version: started.answers_version })
    const [answers, setAnswers] = useState(restoredDraft?.answers ?? started.answers)
    const [receipt, setReceipt] = useState(started.receipt_code)
    const [receivedLate, setReceivedLate] = useState(false)
    const [score, setScore] = useState<ExamScore | null>(null)
    const [status, setStatus] = useState<SaveStatus>(restoredDraft
        ? { phase: 'pending', text: 'Khôi phục từ bản lưu tạm, chờ đồng bộ.' }
        : started.answers_version > 0 ? { phase: 'saved', text: 'Đã tải bài đã lưu' } : { phase: 'idle', text: '' })
    const [error, setError] = useState('')
    const [working, setWorking] = useState(false)
    const [locked, setLocked] = useState(false)
    const [retrySubmit, setRetrySubmit] = useState(false)
    const [expiredDeadline, setExpiredDeadline] = useState<number | null>(null)
    const [canWrite, setCanWrite] = useState(started.write_epoch !== null && !started.takeover_required)
    const [integrityCounters, setIntegrityCounters] = useState(started.integrity)
    const running = receipt === null && started.status === 'in_progress'
    const getAttemptToken = useCallback(() => auth.current.token, [])
    const getWriteEpoch = useCallback(() => auth.current.epoch, [])
    const setAttemptToken = useCallback((token: string) => { auth.current.token = token }, [])
    // Máy khác vừa bấm "Tiếp tục trên thiết bị này": số quyền ghi trên máy chủ lớn hơn số máy này giữ.
    // Chỉ so lớn hơn để phản hồi cũ đến muộn không khóa nhầm máy vừa nhận quyền.
    const onEpoch = useCallback((epoch: number) => {
        const own = auth.current.epoch
        if (own === null || epoch <= own) return
        auth.current.epoch = null
        setLocked(true)
        setStatus({ phase: 'notice', text: 'Bài trên thiết bị này chưa được gửi.' })
        setError('Lượt thi đã chuyển sang thiết bị khác. Hãy tiếp tục trên thiết bị đang giữ quyền làm bài.')
    }, [])
    const { timing, applyTiming, control } = useAttemptTiming({
        started, active: running, getToken: getAttemptToken, setToken: setAttemptToken, onEpoch,
    })
    const inProgress = running && !control
    const deadlineReached = expiredDeadline === timing.deadlineAt
    const attemptEnded = !inProgress || deadlineReached
    const hasResult = receipt !== null || control?.action === 'force_submitted'
    const scoreRevision = useLiveRevision(hasResult, 'scores', 'exams')
    const settlementRevision = useLiveRevision(deadlineReached && !hasResult, 'exams')

    useEffect(() => {
        if (!hasResult) return
        const controller = new AbortController()
        void getExamScores(controller.signal).then(({ data }) => {
            if (controller.signal.aborted) return
            const current = data.find(row => row.attempt_id === attemptId)
            setScore(current ?? null)
        }).catch(() => {
            // Keep the confirmed submission score while the connection recovers.
        })
        return () => controller.abort()
    }, [attemptId, hasResult, scoreRevision])

    // `latest` là bản trên máy, `saved` là bản máy chủ đã nhận; so sánh tham chiếu để biết còn gì chưa gửi.
    const latest = useRef(restoredDraft?.answers ?? started.answers)
    const saved = useRef(started.answers)
    const savedProgress = useRef<IntegrityCounters | undefined>(started.integrity)
    const saveTask = useRef<Promise<void> | null>(null)
    const saveClosedAt = useRef<number | null>(null)
    const finalSave = useRef<Promise<void> | null>(null)
    const pendingSave = useRef<StudentAnswers | null>(restoredDraft?.sent ?? null)
    const previousSave = useRef(restoredDraft?.previous)
    const exitSnapshot = useRef<StudentAnswers | null>(null)
    const detached = useRef(false)
    const draftClosed = useRef(false)
    const pendingSubmit = useRef<{ key: string; answers: StudentAnswers } | null>(null)
    const submitting = useRef(false)

    const integrity = useExamIntegrity({
        attemptId, getAttemptToken, getWriteEpoch, serverCounters: integrityCounters,
        enabled: !attemptEnded && canWrite && !locked,
    })
    const { getProgress } = integrity
    const loadImage = useCallback<LoadExamImage>((reference, signal) =>
        loadStudentExamImage(attemptId, auth.current.token, reference, signal), [attemptId])
    const loadPdf = useCallback((signal: AbortSignal) =>
        loadStudentExamPdf(attemptId, auth.current.token, signal, examId), [attemptId, examId])

    const persistDraft = useCallback(() => {
        const { epoch, version } = auth.current
        if (detached.current || draftClosed.current || epoch === null) return false
        return writeStudentAttemptDraft(draftKey, latest.current === saved.current ? null : {
            epoch, version, answers: latest.current, sent: pendingSave.current, previous: previousSave.current,
        })
    }, [draftKey])

    const clearDraft = useCallback(() => {
        draftClosed.current = true
        writeStudentAttemptDraft(draftKey, null)
    }, [draftKey])

    const flush = useCallback((leaving = false) => {
        if (saveTask.current && (!leaving || exitSnapshot.current === latest.current)) return saveTask.current
        const { epoch, token, version } = auth.current
        const progress = getProgress()
        const progressChanged = Object.entries(progress).some(([key, value]) =>
            value > (savedProgress.current?.[key as keyof IntegrityCounters] ?? 0))
        if (epoch === null || saveClosedAt.current === timing.deadlineAt || pendingSubmit.current
            || latest.current === saved.current && !pendingSave.current && !progressChanged) {
            return Promise.resolve()
        }
        const snapshot = leaving ? latest.current : pendingSave.current ?? latest.current
        if (pendingSave.current && pendingSave.current !== snapshot) previousSave.current = pendingSave.current
        exitSnapshot.current = leaving ? snapshot : null
        pendingSave.current = snapshot
        persistDraft()
        setStatus({ phase: 'saving', text: 'Đang lưu…' })
        const request = saveStudentAnswers(
            attemptId, token, epoch, version, snapshot, progress, leaving, previousSave.current,
        ).then(result => {
            // An earlier request may complete after the exit save or after a new room mounts.
            if (saveTask.current !== request || detached.current) return
            pendingSave.current = null
            previousSave.current = undefined
            saved.current = snapshot
            savedProgress.current = progress
            auth.current.version = result.answers_version
            persistDraft()
            applyTiming(result)
            const time = new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })
                .format(new Date(result.server_now))
            setStatus(latest.current === snapshot
                ? { phase: 'saved', text: `Đã tự động lưu lúc ${time}` }
                : { phase: 'pending', text: 'Đang chờ lưu…' })
        }).catch(reason => {
            if (saveTask.current !== request || detached.current) return
            const code = isAxiosError(reason) ? reason.response?.status : undefined
            if (code === 410 && Date.now() >= timing.endsAt) {
                // Lưu nháp đã đóng, nhưng vẫn có thể gửi bản trên máy qua API nộp bài.
                saveClosedAt.current = timing.deadlineAt
                setStatus({ phase: 'failed', text: 'Bài chưa đồng bộ' })
                return
            }
            if (code && code < 500) {
                auth.current.epoch = null
                setLocked(true)
                setError(requestError(reason, 'Chưa lưu được bài. Hãy mở lại phòng thi để tiếp tục.'))
            }
            setStatus({ phase: 'failed', text: 'Bài chưa đồng bộ' })
        }).finally(() => {
            if (saveTask.current === request) saveTask.current = null
        })
        saveTask.current = request
        return request
    }, [applyTiming, attemptId, getProgress, persistDraft, timing.deadlineAt, timing.endsAt])

    const saveOnLeave = useEffectEvent(() => {
        if (!inProgress || !canWrite || locked || draftClosed.current || pendingSubmit.current ||
            submitting.current || latest.current === saved.current) return
        persistDraft()
        if (navigator.onLine) void flush(true)
    })

    useEffect(() => {
        detached.current = false
        const leave = () => saveOnLeave()
        const visibility = () => {
            if (document.visibilityState === 'hidden') leave()
        }
        document.addEventListener('visibilitychange', visibility)
        window.addEventListener('pagehide', leave)
        window.addEventListener('popstate', leave)
        return () => {
            document.removeEventListener('visibilitychange', visibility)
            window.removeEventListener('pagehide', leave)
            window.removeEventListener('popstate', leave)
            leave()
            detached.current = true
        }
    }, [])

    useEffect(() => {
        if (!inProgress) return
        const { endsAt, deadlineAt } = timing
        function closeWhenDue() {
            if (Date.now() < endsAt || expiredDeadline === deadlineAt) return
            setExpiredDeadline(deadlineAt)
            // Sau giới hạn chỉnh bài, bộ đệm phía máy chủ vẫn cho đồng bộ bản cuối.
            if (canWrite && !locked && navigator.onLine) {
                finalSave.current = flush().then(() => {
                    // Chỉ gửi tiếp khi lần vừa đợi chưa lưu được đáp án cuối.
                    // Nếu mất phản hồi của bản cũ, gửi kèm nó để máy chủ đối chiếu.
                    if (latest.current !== saved.current && !detached.current && navigator.onLine) {
                        return flush(pendingSave.current !== null && pendingSave.current !== latest.current)
                    }
                })
            }
        }
        const timer = window.setTimeout(closeWhenDue, Math.max(0, endsAt - Date.now()))
        window.addEventListener('focus', closeWhenDue)
        document.addEventListener('visibilitychange', closeWhenDue)
        return () => {
            window.clearTimeout(timer)
            window.removeEventListener('focus', closeWhenDue)
            document.removeEventListener('visibilitychange', closeWhenDue)
        }
    }, [canWrite, expiredDeadline, flush, inProgress, locked, timing])

    useEffect(() => {
        if (control || score || working || retrySubmit || (!deadlineReached && started.status === 'in_progress')) return
        const controller = new AbortController()
        let timer: number | undefined
        async function checkResult() {
            await (finalSave.current ?? saveTask.current)
            if (controller.signal.aborted) return
            if ((latest.current !== saved.current || pendingSave.current) && !locked) {
                // Hết giờ khi còn đáp án chưa gửi (thường do mất mạng): để em nộp bản trên máy. Quá ân hạn thì máy chủ
                // giữ làm bản nộp muộn cho cô duyệt, không thay bài đã chốt.
                setStatus({ phase: 'notice', text: 'Còn đáp án chưa gửi lên máy chủ. Khi có mạng, bấm Nộp lại để gửi.' })
                setRetrySubmit(true)
                return
            }
            // Lượt đã bị khóa (phiên làm bài hết hạn hoặc máy chủ từ chối): bản trên máy không gửi được nữa,
            // nên không mời bấm Nộp lại mà chờ kết quả theo đáp án máy chủ đã lưu.
            if (locked && latest.current !== saved.current) {
                setStatus({ phase: 'notice', text: 'Không gửi được phần chưa đồng bộ. Hệ thống chốt theo đáp án đã lưu trước đó; báo cô nếu cần.' })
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
    }, [attemptId, clearDraft, control, deadlineReached, examId, locked, retrySubmit, score, settlementRevision, started.status, working])

    useEffect(() => {
        if (!inProgress) return
        // Sau giờ nộp, lưu nháp bị từ chối và khóa lượt; phần chưa gửi đi theo đường Nộp lại.
        const sync = () => { if (canWrite && !locked && !deadlineReached && navigator.onLine) void flush() }
        const offline = () => {
            if (!canWrite || locked || deadlineReached || latest.current === saved.current) return
            setStatus(previous => previous.phase === 'notice' ? previous : { phase: 'failed', text: 'Bài chưa đồng bộ' })
        }
        if (!navigator.onLine) offline()
        else if (restoredDraft) sync()
        const timer = window.setInterval(sync, saveIntervalMs)
        const warn = (event: BeforeUnloadEvent) => {
            if (latest.current === saved.current && !pendingSubmit.current) return
            event.preventDefault()
        }
        window.addEventListener('online', sync)
        window.addEventListener('offline', offline)
        window.addEventListener('beforeunload', warn)
        return () => {
            window.clearInterval(timer)
            window.removeEventListener('online', sync)
            window.removeEventListener('offline', offline)
            window.removeEventListener('beforeunload', warn)
        }
    }, [canWrite, deadlineReached, flush, inProgress, locked, restoredDraft])

    const inputLocked = !canWrite || working || locked || retrySubmit || attemptEnded

    function setAnswer(questionId: string, value?: StudentAnswer) {
        if (inputLocked || Date.now() >= timing.endsAt) return
        const next = { ...latest.current }
        if (value === undefined || value === '') delete next[questionId]
        else next[questionId] = value
        latest.current = next
        setAnswers(next)
        const persisted = persistDraft()
        setStatus(previous => ({
            phase: !persisted || !navigator.onLine || previous.phase === 'failed' ? 'failed' : 'pending',
            text: persisted ? 'Đã lưu tạm trong thẻ này. Đừng đóng thẻ khi chưa đồng bộ.' : 'Chưa lưu được bản nháp. Giữ thẻ này mở để đồng bộ.',
        }))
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
            previousSave.current = undefined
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

    /** Gửi lại cùng khóa nộp khi lần trước chưa xác nhận, để máy chủ không tạo hai bản nộp. */
    async function submit() {
        if (working || submitting.current || auth.current.epoch === null) return
        submitting.current = true
        setWorking(true)
        setError('')
        try {
            const request = pendingSubmit.current ?? { key: createExamClientId(), answers: latest.current }
            pendingSubmit.current = request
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
            if (reason instanceof ExamIdUnavailable) {
                setError(reason.message)
                return
            }
            const response = isAxiosError<{ detail?: { code?: string } }>(reason) ? reason.response : undefined
            const code = response?.status
            if (code === 409 && response?.data?.detail?.code === 'epoch_mismatch') {
                auth.current.epoch = null
                setLocked(true)
                setStatus({ phase: 'notice', text: 'Bài trên thiết bị này chưa được gửi.' })
                setError('Lượt thi đã chuyển sang thiết bị khác. Hãy tiếp tục trên thiết bị đang giữ quyền làm bài.')
            } else if (code === 401 || code === 403) {
                // Token lượt thi hết hạn (quá 60 phút sau giờ nộp) hoặc không còn hợp lệ: gửi lại cũng bị từ chối.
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

    return {
        answers, timing, control, receipt, receivedLate, score, status: status.text, savePhase: status.phase,
        error, working, locked, retrySubmit, canWrite,
        deadlineReached, attemptEnded, inputLocked, integrity, loadImage, loadPdf, setAnswer, changeDevice, submit,
    }
}
