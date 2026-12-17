'use client'

import { isAxiosError } from 'axios'
import { useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuthProfile } from '../../../../auth/guards/AuthGuard'
import { StudentExamOverview } from '../../overview/pages/StudentExamOverview'
import { StudentExamAttempt } from '../components/StudentExamAttempt'
import { StudentExamLobby } from '../components/StudentExamLobby'
import { StudentExamReview } from '../components/StudentExamReview'
import { exitFullscreen, isFullscreen, isFullscreenSupported, requestFullscreen } from '../integrity/fullscreen'
import { listStudentExams, startStudentExam } from '../services/studentExamRoomService'
import { readStudentAttemptDraft, writeStudentAttemptDraft, type StudentAttemptDraft } from '../services/studentAttemptDraft'
import type { StartedExam, StudentExam } from '../types/studentExamRoomTypes'

type ExamList = StudentExam[] | 'loading' | 'failed'
const EXAM_LIST_REFRESH_MIN_MS = 5_000
const EXAM_LIST_REFRESH_JITTER_MS = 3_000

function startErrorMessage(error: unknown): string {
    if (isAxiosError(error)) {
        const detail: unknown = error.response?.data?.detail
        if (typeof detail === 'string') return detail
        if (detail && typeof detail === 'object' && 'message' in detail && typeof detail.message === 'string') {
            return detail.message
        }
    }
    return 'Không vào được phòng thi. Vui lòng thử lại.'
}

function openReview(examId: number, attemptId: number, includeAnswers: boolean) {
    const query = new URLSearchParams({ exam: String(examId), review: String(attemptId) })
    if (!includeAnswers) query.set('receipt', '1')
    window.history.pushState(null, '', '?' + query)
}

export function StudentExamRoomPage() {
    const profile = useAuthProfile()
    const query = useSearchParams()
    const examId = Number(query.get('exam'))
    const attemptId = Number(query.get('review'))
    const [exams, setExams] = useState<ExamList>('loading')
    const [revision, setRevision] = useState(0)
    const [starting, setStarting] = useState<number | null>(null)
    const [startError, setStartError] = useState('')
    const [started, setStarted] = useState<(StartedExam & {
        examId: number; draftKey: string; restoredDraft: StudentAttemptDraft | null
    }) | null>(null)
    const [lobby, setLobby] = useState<{ exam: StudentExam; opensAt: number } | null>(null)
    const review = !started && !lobby && Number.isSafeInteger(examId) && examId > 0
        && Number.isSafeInteger(attemptId) && attemptId > 0
    const showingExamList = !started && !review && !lobby
    const entryRequest = useRef<AbortController | null>(null)
    const enteredFullscreen = useRef(false)
    const leaveFullscreen = useCallback(() => {
        if (!enteredFullscreen.current) return
        enteredFullscreen.current = false
        void exitFullscreen()
    }, [])

    useEffect(() => {
        if (!showingExamList) return
        const controller = new AbortController()
        let pending = false
        async function refresh() {
            if (pending || document.hidden || controller.signal.aborted) return
            pending = true
            try {
                const items = await listStudentExams(controller.signal)
                if (!controller.signal.aborted) setExams(items)
            } catch {
                if (!controller.signal.aborted) setExams(previous => Array.isArray(previous) ? previous : 'failed')
            } finally {
                pending = false
            }
        }
        void refresh()
        const refreshInterval = EXAM_LIST_REFRESH_MIN_MS + Math.random() * EXAM_LIST_REFRESH_JITTER_MS
        const timer = window.setInterval(refresh, refreshInterval)
        document.addEventListener('visibilitychange', refresh)
        window.addEventListener('online', refresh)
        return () => {
            controller.abort()
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', refresh)
            window.removeEventListener('online', refresh)
        }
    }, [revision, showingExamList])

    useEffect(() => () => {
        entryRequest.current?.abort()
        leaveFullscreen()
    }, [leaveFullscreen])

    async function enter(examId: number) {
        if (entryRequest.current || !profile) return
        const controller = new AbortController()
        entryRequest.current = controller
        setStarting(examId)
        setStartError('')
        try {
            // iPhone Safari không cho trang web vào toàn màn hình: vẫn cho vào thi, việc chuyển tab vẫn được ghi lại.
            if (isFullscreenSupported() && !isFullscreen()) {
                // Bắt đầu ngay từ thao tác bấm, trước khi chờ API tạo lượt thi.
                const full = await requestFullscreen()
                if (controller.signal.aborted) {
                    if (full) void exitFullscreen()
                    return
                }
                if (!full) {
                    setStartError('Chưa bật được chế độ toàn màn hình. Hãy bấm lại để vào thi.')
                    return
                }
                enteredFullscreen.current = true
            }
            const listed = Array.isArray(exams) ? exams.find(exam => exam.exam_id === examId) : undefined
            if (!lobby && listed?.state === 'lobby' && typeof listed.opens_in_seconds === 'number') {
                // Phòng chờ chưa tạo lượt thi: đề và giờ làm bài chỉ bắt đầu khi em bấm Bắt đầu sau giờ mở.
                setLobby({ exam: listed, opensAt: performance.now() + listed.opens_in_seconds * 1000 })
                return
            }
            const attempt = await startStudentExam(examId, controller.signal)
            if (controller.signal.aborted) return
            if (isFullscreenSupported() && !isFullscreen()) {
                leaveFullscreen()
                reloadExams()
                setStartError('Bạn đã thoát toàn màn hình khi đang mở bài. Bấm Tiếp tục để vào lại ở chế độ toàn màn hình.')
                return
            }
            const draftKey = `lms-student-exam-draft:${profile.id}:${examId}:${attempt.attempt_id}`
            if (attempt.status !== 'in_progress') writeStudentAttemptDraft(draftKey, null)
            setLobby(null)
            setStarted({ ...attempt, examId, draftKey, restoredDraft: readStudentAttemptDraft(draftKey, attempt) })
        } catch (error) {
            leaveFullscreen()
            if (!controller.signal.aborted) {
                if (isAxiosError(error) && error.response?.status === 403) reloadExams()
                setStartError(startErrorMessage(error))
            }
        } finally {
            if (entryRequest.current === controller) entryRequest.current = null
            if (!controller.signal.aborted) setStarting(null)
        }
    }

    function reloadExams() {
        setExams('loading')
        setStartError('')
        setRevision(value => value + 1)
    }

    if (review) {
        return <StudentExamReview key={attemptId} examId={examId} attemptId={attemptId}
            includeAnswers={query.get('receipt') !== '1'} onBack={() => {
                window.history.replaceState(null, '', '/student-exams')
                reloadExams()
            }} />
    }

    if (lobby) {
        return <StudentExamLobby title={lobby.exam.title} durationMinutes={lobby.exam.duration_minutes}
            opensAt={lobby.opensAt} starting={starting !== null} error={startError}
            onStart={() => void enter(lobby.exam.exam_id)} onBack={() => {
                entryRequest.current?.abort()
                leaveFullscreen()
                setLobby(null)
                reloadExams()
            }} />
    }

    if (started) {
        return (
            <StudentExamAttempt key={started.attempt_id} started={started} examId={started.examId}
                draftKey={started.draftKey} restoredDraft={started.restoredDraft} onReview={() => {
                leaveFullscreen()
                openReview(started.examId, started.attempt_id, false)
                setStarted(null)
            }} onResumeFullscreen={async () => {
                const full = await requestFullscreen()
                if (full) enteredFullscreen.current = true
                return full
            }} onBack={() => {
                leaveFullscreen()
                setStarted(null)
                reloadExams()
            }} />
        )
    }

    return <StudentExamOverview exams={exams} starting={starting} startError={startError} onEnter={enter}
        onReview={(id, attempt) => openReview(id, attempt, true)} onReload={reloadExams} />
}
