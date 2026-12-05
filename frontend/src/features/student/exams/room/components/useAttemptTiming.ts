import { isAxiosError } from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadStudentAttemptTiming } from '../services/studentExamRoomService'
import type { AttemptTiming, StartedExam } from '../types/studentExamRoomTypes'

/** Quy giờ máy chủ về đồng hồ máy em: chỉ dùng khoảng còn lại, không tin giờ tuyệt đối của thiết bị. */
export function examTiming(deadline: string, serverNow: string, startedAt: string) {
    const end = Date.parse(deadline)
    const remaining = end - Date.parse(serverNow)
    const total = end - Date.parse(startedAt)
    return {
        deadlineAt: end,
        endsAt: Date.now() + Math.max(0, Number.isFinite(remaining) ? remaining : 0),
        totalMs: Number.isFinite(total) && total > 0 ? total : 1,
    }
}

export type ExamTiming = ReturnType<typeof examTiming>

/** Giữ hạn nộp theo máy chủ: hỏi lại định kỳ để nhận gia hạn, chỉ chấp nhận hạn mới không sớm hơn hạn cũ. */
export function useAttemptTiming({ started, active, getToken, setToken }: {
    started: StartedExam
    active: boolean
    getToken: () => string
    setToken: (token: string) => void
}) {
    const startedAt = started.started_at ?? started.server_now
    const [timing, setTiming] = useState(() => examTiming(started.deadline_at, started.server_now, startedAt))
    const latestDeadline = useRef(Date.parse(started.deadline_at))
    const { attempt_id: attemptId } = started

    const applyTiming = useCallback((response: AttemptTiming) => {
        const deadline = Date.parse(response.deadline_at)
        if (!Number.isFinite(deadline) || deadline < latestDeadline.current) return
        if (response.attempt_token) setToken(response.attempt_token)
        if (deadline === latestDeadline.current) return
        latestDeadline.current = deadline
        setTiming(examTiming(response.deadline_at, response.server_now, startedAt))
    }, [setToken, startedAt])

    useEffect(() => {
        if (!active) return
        const controller = new AbortController()
        // Lệch nhịp theo lượt thi để cả phòng không hỏi máy chủ cùng một lúc.
        const interval = 5_000 + (attemptId % 30) * 100
        let timer: number
        let pending = false
        let stopped = false

        async function refreshTiming() {
            if (pending || stopped || document.hidden || !navigator.onLine) return
            window.clearTimeout(timer)
            pending = true
            try {
                const response = await loadStudentAttemptTiming(attemptId, getToken(), controller.signal)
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
    }, [active, applyTiming, attemptId, getToken])

    return { timing, applyTiming }
}
