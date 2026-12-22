import { useEffect, useState } from 'react'
import { beforeLiveConnection } from './liveConnection'
import { authenticatedApi } from '../features/auth/session/authenticatedApi'

export type Topic = 'admin_access' | 'admin_operations' | 'admin_sessions' | 'admin_journal' | 'journal' | 'notices' | 'materials' | 'schedule' | 'classes' | 'class_catalog' | 'exams' | 'directory' | 'monitor' | 'reports' | 'personal' | 'practice' | 'draft' | 'integrity' | 'scores' | 'attendance' | 'roster' | 'profile' | 'account' | 'questions' | 'papers' | 'finance'
type Listener = {
    topics: readonly Topic[]
    refresh: (ownScoreChanged?: boolean, personalChanged?: boolean, examDelay?: number, monitorOnly?: boolean) => void
}
const listeners = new Set<Listener>()
let stop: (() => void) | undefined

// All visible components in a tab share one connection. Only revision numbers
// travel here. Each view still fetches its own data with its normal permissions.
function connect() {
    let request: AbortController | undefined
    let retry: number | undefined
    let previous: Partial<Record<Topic, string>> | undefined
    let failures = 0
    let fallback: number | undefined

    function disconnect() {
        window.clearTimeout(retry)
        window.clearInterval(fallback)
        fallback = undefined
        request?.abort()
        request = undefined
    }

    async function start() {
        disconnect()
        if (document.hidden || !navigator.onLine || !listeners.size) return
        const controller = new AbortController()
        request = controller
        const pending = beforeLiveConnection()
        if (pending) await pending
        if (controller.signal.aborted || request !== controller) return
        const started = performance.now()
        let watchdog = window.setTimeout(() => controller.abort(), 12_000)
        let received = false
        try {
            const response = await authenticatedApi.get<ReadableStream<Uint8Array>>('/changes/stream', {
                signal: controller.signal, adapter: 'fetch', responseType: 'stream', timeout: 80_000,
            })
            const reader = response.data.getReader()
            try {
                let buffer = ''
                const decoder = new TextDecoder()
                while (!controller.signal.aborted) {
                    const { done, value } = await reader.read()
                    if (done || controller.signal.aborted) break
                    buffer += decoder.decode(value, { stream: true })
                    const frames = buffer.split(/\r?\n\r?\n/)
                    buffer = frames.pop() ?? ''
                    for (const frame of frames) {
                        // Server gửi keepalive mỗi 9 giây kể cả khi không có thay đổi.
                        if (frame.startsWith(':') || frame.startsWith('data: ')) {
                            window.clearTimeout(watchdog)
                            watchdog = window.setTimeout(() => controller.abort(), 22_000)
                        }
                        if (!frame.startsWith('data: ')) continue
                        const next = JSON.parse(frame.slice(6)) as Record<Topic, string>
                        received = true
                        failures = 0
                        // Spread tabs, not widgets within a tab. Each frame gets one
                        // delay so the bell, practice and exam reads can share a GET.
                        const examDelay = Math.floor(Math.random() * 25)
                        for (const listener of listeners) {
                            if (!previous) {
                                // A write can land between the page's initial GET and the SSE baseline.
                                listener.refresh(false, false, examDelay)
                            } else if (listener.topics.some(key => next[key] !== previous?.[key])) {
                                listener.refresh(
                                    listener.topics.includes('scores') && next.scores !== previous.scores,
                                    listener.topics.some(key => (key === 'personal' || key === 'draft' || key === 'practice')
                                        && next[key] !== previous?.[key]),
                                    examDelay,
                                    listener.topics.includes('monitor') && listener.topics.every(key =>
                                        key === 'monitor' || key === 'integrity' || next[key] === previous?.[key]),
                                )
                            }
                        }
                        previous = next
                    }
                }
            } finally { await reader.cancel() }
        } catch {
            // Readers behind a buffering proxy still need periodic updates.
        } finally {
            window.clearTimeout(watchdog)
            if (request === controller) {
                // The server normally rotates this stream after a minute.
                // Reconnect promptly on rotation, keep backoff for short failures.
                const rotation = received && performance.now() - started >= 50_000
                const delay = rotation ? 0 : received ? 400 : Math.min(15_000, 1500 * 2 ** Math.min(failures++, 4))
                if (!received) {
                    const refresh = () => listeners.forEach(item => item.refresh())
                    if (failures === 1 || delay >= 10_000) refresh()
                    fallback = window.setInterval(refresh, 10_000)
                }
                retry = window.setTimeout(start, delay + Math.random() * (rotation ? 50 : 800))
            }
        }
    }
    document.addEventListener('visibilitychange', start)
    window.addEventListener('online', start)
    window.addEventListener('offline', disconnect)
    void start()
    return () => {
        disconnect()
        document.removeEventListener('visibilitychange', start)
        window.removeEventListener('online', start)
        window.removeEventListener('offline', disconnect)
    }
}

export function useLiveRevision(enabled: boolean, ...topics: Topic[]) {
    const [revision, setRevision] = useState(0)
    const key = topics.join(',')
    useEffect(() => {
        if (!enabled) return
        let timer: number | undefined
        let reportStart: number | undefined
        const listener: Listener = {
            topics: key.split(',') as Topic[],
            refresh(ownScoreChanged, personalChanged, examDelay, monitorOnly) {
                // Coalesce student activity without postponing the refresh during a long burst.
                if (monitorOnly) {
                    timer ??= window.setTimeout(() => {
                        timer = undefined
                        setRevision(value => value + 1)
                    }, 1000)
                    return
                }
                if (listener.topics.includes('monitor')) {
                    window.clearTimeout(timer)
                    timer = undefined
                }
                // A personal submission only wakes this student's views. Spread shared announcements.
                if (ownScoreChanged) {
                    window.clearTimeout(timer)
                    timer = undefined
                    setRevision(value => value + 1)
                    return
                }
                if (listener.topics.includes('reports')) {
                    // Wait for a short pause in submissions, but still refresh during sustained traffic.
                    const now = performance.now()
                    reportStart ??= now
                    const elapsed = now - reportStart
                    // After a sustained burst, two teacher stream ticks are enough to detect a pause.
                    const quietPeriod = elapsed >= 650 ? 140 : 225
                    window.clearTimeout(timer)
                    timer = window.setTimeout(() => {
                        timer = undefined
                        reportStart = undefined
                        setRevision(value => value + 1)
                    }, Math.min(quietPeriod, Math.max(0, 1400 - elapsed)))
                    return
                }
                if (timer !== undefined) return
                const studentExam = listener.topics.includes('exams') && !listener.topics.includes('monitor')
                // Spread follow-up GETs across students, without starving a busy view.
                timer = window.setTimeout(() => {
                    timer = undefined
                    setRevision(value => value + 1)
                }, listener.topics.includes('integrity')
                    ? 80
                    : studentExam && examDelay !== undefined ? examDelay
                    : 80 + Math.random() * (personalChanged || listener.topics.includes('scores') ? 100 : 400))
            },
        }
        listeners.add(listener)
        stop ??= connect()
        return () => {
            window.clearTimeout(timer)
            listeners.delete(listener)
            if (!listeners.size) {
                stop?.()
                stop = undefined
            }
        }
    }, [enabled, key])
    return revision
}
