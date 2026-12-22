'use client'

import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { authenticatedApi } from '../features/auth/session/authenticatedApi'

export function ActivityPulse() {
    const path = usePathname()
    const [notice, setNotice] = useState('')
    useEffect(() => {
        const controller = new AbortController()
        let timer: number
        let view = true
        let busy = false
        const area = path.includes('materials') ? 'materials' : path.includes('schedule') ? 'schedule' : 'other'
        async function send() {
            if (document.hidden || !navigator.onLine || busy || controller.signal.aborted) return
            busy = true
            try {
                const result = await authenticatedApi.post<{ notice: string }>(
                    '/admin/pulse',
                    { area, view },
                    { signal: controller.signal, timeout: 8000 }
                )
                view = false
                if (!controller.signal.aborted) setNotice(result.data.notice)
            } catch {
                /* A missed heartbeat must not block an exam. */
            } finally {
                busy = false
                if (!controller.signal.aborted) timer = window.setTimeout(send, 24000 + Math.random() * 6000)
            }
        }
        const wake = () => {
            window.clearTimeout(timer)
            void send()
        }
        timer = window.setTimeout(send, 250)
        document.addEventListener('visibilitychange', wake, { signal: controller.signal })
        window.addEventListener('online', wake, { signal: controller.signal })
        return () => {
            controller.abort()
            window.clearTimeout(timer)
        }
    }, [path])
    return notice ? (
        <div role="status" className="bg-amber-100 p-2 text-center text-sm font-semibold break-words text-amber-950">
            {notice}
        </div>
    ) : null
}
