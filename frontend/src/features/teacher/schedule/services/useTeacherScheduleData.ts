import { useLiveRevision } from '../../../../lib/useLiveRevision'
import { useEffect, useState } from 'react'
import { subscribeScheduleChanges } from './scheduleChanges'

type Snapshot<T> = { key: string; data?: T; failed: boolean }

export function useTeacherScheduleData<T>(
    preview: boolean, key: string, load: (key: string, signal: AbortSignal) => Promise<T>, revision: number | string = 0,
) {
    const [snapshot, setSnapshot] = useState<Snapshot<T>>()
    const [attempt, setAttempt] = useState(0)
    const live = useLiveRevision(!preview, 'schedule', 'classes', 'directory')

    useEffect(() => {
        if (preview) return
        let active: AbortController | undefined
        let disposed = false
        async function refresh() {
            if (disposed || document.hidden || active) return
            const request = new AbortController()
            active = request
            try {
                const data = await load(key, request.signal)
                if (!request.signal.aborted) setSnapshot({ key, data, failed: false })
            } catch {
                if (!request.signal.aborted) {
                    setSnapshot(previous => ({
                        key, failed: true, data: previous?.key === key ? previous.data : undefined,
                    }))
                }
            } finally {
                if (active === request) active = undefined
            }
        }

        const resume = () => void refresh()
        const invalidate = () => {
            active?.abort()
            active = undefined
            void refresh()
        }
        const unsubscribe = subscribeScheduleChanges(invalidate)
        const timer = window.setInterval(resume, 90_000)
        window.addEventListener('focus', resume)
        window.addEventListener('online', invalidate)
        document.addEventListener('visibilitychange', resume)
        resume()
        return () => {
            disposed = true
            active?.abort()
            unsubscribe()
            window.clearInterval(timer)
            window.removeEventListener('focus', resume)
            window.removeEventListener('online', invalidate)
            document.removeEventListener('visibilitychange', resume)
        }
    }, [preview, key, load, revision, attempt, live])

    const current = snapshot?.key === key ? snapshot : undefined
    return { data: current?.data, failed: current?.failed ?? false, retry: () => setAttempt(n => n + 1) }
}
