import { useEffect, useRef, useState } from 'react'
import { getTeacherAttendance, streamTeacherAttendance, type SessionAttendance } from './services/teacherAttendanceService'

const reconnectDelay = 5_000
const warningDelay = 10_000

export function useLiveAttendance(sessionId: number, enabled: boolean) {
    const [attendance, setAttendance] = useState<SessionAttendance | 'failed' | null>(null)
    const [reconnecting, setReconnecting] = useState(false)
    const [reload, setReload] = useState(0)
    const revision = useRef(0)

    useEffect(() => {
        if (!enabled) return
        let connection: AbortController | undefined
        let timer: number | undefined
        let warningTimer: number | undefined
        function waitForData() {
            // Keep the original deadline across retries, including the fallback GET.
            if (warningTimer !== undefined || document.hidden) return
            warningTimer = window.setTimeout(() => setReconnecting(true), warningDelay)
        }
        function clearWarningTimer() {
            window.clearTimeout(warningTimer)
            warningTimer = undefined
        }
        async function connect() {
            if (connection || document.hidden) return
            waitForData()
            const request = new AbortController()
            connection = request
            const requestRevision = revision.current
            function update(result: SessionAttendance) {
                if (request.signal.aborted || requestRevision !== revision.current) return
                clearWarningTimer()
                setReconnecting(false)
                setAttendance(result)
            }
            let delay = 0
            try {
                await streamTeacherAttendance(sessionId, request.signal, update)
            } catch {
                if (request.signal.aborted) return
                waitForData()
                delay = reconnectDelay
                try {
                    update(await getTeacherAttendance(sessionId, request.signal))
                } catch {
                    if (!request.signal.aborted && requestRevision === revision.current) {
                        setAttendance(current => current ?? 'failed')
                    }
                }
            } finally {
                if (connection === request) {
                    connection = undefined
                    if (!request.signal.aborted) timer = window.setTimeout(connect, delay)
                }
            }
        }
        function disconnect() {
            clearWarningTimer()
            connection?.abort()
            connection = undefined
            window.clearTimeout(timer)
        }
        function syncVisibility() {
            if (document.hidden) disconnect()
            else {
                window.clearTimeout(timer)
                void connect()
            }
        }
        function reconnectNow() {
            if (document.hidden) return
            connection?.abort()
            connection = undefined
            window.clearTimeout(timer)
            void connect()
        }
        syncVisibility()
        window.addEventListener('offline', waitForData)
        window.addEventListener('online', reconnectNow)
        document.addEventListener('visibilitychange', syncVisibility)
        return () => {
            disconnect()
            window.removeEventListener('offline', waitForData)
            window.removeEventListener('online', reconnectNow)
            document.removeEventListener('visibilitychange', syncVisibility)
        }
    }, [sessionId, enabled, reload])

    // A response started before a local write must never replace the corrected roster.
    function invalidate() {
        revision.current += 1
    }

    function refresh() {
        setReload(current => current + 1)
    }

    return { attendance, reconnecting, setAttendance, invalidate, refresh }
}
