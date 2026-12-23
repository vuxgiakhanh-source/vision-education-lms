import { isAxiosError } from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import { examTiming } from '../../../../../components/exams/examTiming'
import { loadStudentAttemptTiming, watchAttemptTiming } from '../services/studentExamRoomService'
import type { AttemptControl, AttemptTiming, StartedExam } from '../types/studentExamRoomTypes'

/** Nhận thay đổi hạn qua SSE, dùng GET dự phòng khi mất luồng. */
export function useAttemptTiming({ started, active, getToken, setToken, onEpoch }: {
    started: StartedExam
    active: boolean
    getToken: () => string
    setToken: (token: string) => void
    // Quyền ghi hiện hành trên máy chủ; máy cũ khóa nhập khi lượt đã chuyển sang máy khác.
    onEpoch?: (epoch: number) => void
}) {
    const startedAt = started.started_at ?? started.server_now
    const [timing, setTiming] = useState(() => examTiming(started.deadline_at, started.server_now, startedAt))
    const latestServerTime = useRef(Date.parse(started.server_now))
    const latestDeadline = useRef(Date.parse(started.deadline_at))
    const { attempt_id: attemptId } = started
    const [control, setControl] = useState<AttemptControl | null>(null)

    const applyTiming = useCallback((response: AttemptTiming) => {
        const deadline = Date.parse(response.deadline_at)
        // A transfer can shorten a deadline. Ignore older responses, not earlier deadlines.
        const serverTime = Date.parse(response.server_now)
        if (!Number.isFinite(deadline) || !Number.isFinite(serverTime) || serverTime < latestServerTime.current) return
        latestServerTime.current = serverTime
        if (response.attempt_token) setToken(response.attempt_token)
        if (typeof response.write_epoch === 'number') onEpoch?.(response.write_epoch)
        if (deadline === latestDeadline.current) return
        latestDeadline.current = deadline
        setTiming(examTiming(response.deadline_at, response.server_now, startedAt))
    }, [onEpoch, setToken, startedAt])

    useEffect(() => {
        if (!active || control) return
        const controller = new AbortController()
        // Lệch nhịp theo lượt thi để cả phòng không hỏi máy chủ cùng một lúc.
        const interval = 5_000 + (attemptId % 30) * 100
        let timer: number
        let pending = false
        let stopped = false
        let stream: AbortController | undefined
        let retry: number | undefined
        let watchdog: number | undefined
        let healthy = false

        function receive(value: AttemptTiming | AttemptControl) {
            if (controller.signal.aborted || stopped) return
            if ('action' in value) {
                stopped = true
                setControl(value)
            } else applyTiming(value)
        }

        async function connect() {
            if (stopped || controller.signal.aborted || document.hidden || !navigator.onLine || stream) return
            window.clearTimeout(retry)
            const current = new AbortController()
            stream = current
            watchdog = window.setTimeout(() => current.abort(), 4_000)
            let received = false
            try {
                await watchAttemptTiming(attemptId, getToken(), current.signal, receive, () => {
                    healthy = true
                    received = true
                    window.clearTimeout(timer)
                    window.clearTimeout(watchdog)
                    watchdog = window.setTimeout(() => current.abort(), 12_000)
                })
            } catch {
                // A proxy may buffer or reject the stream. GET remains available.
            } finally {
                healthy = false
                stream = undefined
                window.clearTimeout(watchdog)
                if (!controller.signal.aborted && !stopped) {
                    if (!received) void refreshTiming()
                    else {
                        window.clearTimeout(timer)
                        timer = window.setTimeout(refreshTiming, interval)
                    }
                    retry = window.setTimeout(connect, received ? 150 + Math.random() * 100 : 4_000 + Math.random() * 1_500)
                }
            }
        }

        async function refreshTiming() {
            if (healthy || pending || stopped || document.hidden || !navigator.onLine) return
            window.clearTimeout(timer)
            pending = true
            try {
                const response = await loadStudentAttemptTiming(attemptId, getToken(), controller.signal)
                receive(response)
            } catch (reason) {
                const status = isAxiosError(reason) ? reason.response?.status : undefined
                stopped = status === 401 || status === 403
            } finally {
                pending = false
                if (!controller.signal.aborted && !stopped && !healthy) timer = window.setTimeout(refreshTiming, interval)
            }
        }

        function resume() {
            if (document.hidden || !navigator.onLine) stream?.abort()
            else void connect()
        }
        void connect()
        window.addEventListener('online', resume)
        window.addEventListener('offline', resume)
        document.addEventListener('visibilitychange', resume)
        return () => {
            controller.abort()
            stream?.abort()
            window.clearTimeout(retry)
            window.clearTimeout(watchdog)
            window.clearTimeout(timer)
            window.removeEventListener('online', resume)
            window.removeEventListener('offline', resume)
            document.removeEventListener('visibilitychange', resume)
        }
    }, [active, applyTiming, attemptId, getToken, control])

    return { timing, applyTiming, control }
}
