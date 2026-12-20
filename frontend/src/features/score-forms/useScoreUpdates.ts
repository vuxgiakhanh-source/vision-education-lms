import { useEffect, useEffectEvent, useState } from 'react'
import { authenticatedApi } from '../auth/session/authenticatedApi'

export function useScoreUpdates(path: string | null, onData: (data: unknown) => void, reload = 0) {
    const [revision, setRevision] = useState(0)
    const receive = useEffectEvent((message: string) => {
        if (message === 'refresh') {
            setRevision(n => n + 1)
            return
        }
        const data: unknown = JSON.parse(message)
        onData(data)
    })
    useEffect(() => {
        if (!path) return
        const url = path + '/stream'
        let controller: AbortController | undefined
        let timer: ReturnType<typeof setTimeout>
        const refresh = () => setRevision(n => n + 1)

        async function connect() {
            clearTimeout(timer)
            controller?.abort()
            controller = new AbortController()
            const { signal } = controller
            if (document.hidden || !navigator.onLine) return
            const start = Date.now()
            // A buffering proxy may return headers but never forward the first event.
            const watchdog = window.setTimeout(() => {
                if (!signal.aborted) refresh()
            }, 15_000)
            let received = false
            try {
                const response = await authenticatedApi.get<ReadableStream<Uint8Array>>(url, {
                    signal, adapter: 'fetch', responseType: 'stream', timeout: 45_000,
                })
                const reader = response.data.getReader()
                try {
                    const decoder = new TextDecoder()
                    let buffer = ''
                    while (!signal.aborted) {
                        const { done, value } = await reader.read()
                        if (done || signal.aborted) break
                        buffer += decoder.decode(value, { stream: true })
                        const events = buffer.split(/\r?\n\r?\n/)
                        buffer = events.pop() ?? ''
                        for (const event of events) {
                            if (!event.startsWith('data: ')) continue
                            receive(event.slice(6))
                            received = true
                            window.clearTimeout(watchdog)
                        }
                    }
                } finally { await reader.cancel() }
                if (!received && !signal.aborted) refresh()
            } catch {
                // Keep the normal GET working even when a proxy blocks streaming.
                if (!signal.aborted) refresh()
            } finally { window.clearTimeout(watchdog) }
            if (!signal.aborted) timer = setTimeout(connect, Date.now() - start < 5000 ? 5000 : 300)
        }

        void connect()
        document.addEventListener('visibilitychange', connect)
        window.addEventListener('online', connect)
        return () => {
            document.removeEventListener('visibilitychange', connect)
            window.removeEventListener('online', connect)
            clearTimeout(timer)
            controller?.abort()
        }
    }, [path, reload])
    return revision
}
