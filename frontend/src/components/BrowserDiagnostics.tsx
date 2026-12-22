'use client'

import { useEffect } from 'react'
import { getAccessToken } from '../features/auth/session/accessToken'
import { env } from '../lib/config'

function area() {
    const path = window.location.pathname
    if (path.startsWith('/admin')) return 'admin'
    if (path.startsWith('/teacher-')) return 'teacher'
    if (path.startsWith('/student-')) return 'student'
    if (path === '/login' || path === '/change-password') return 'account'
    return 'other'
}

const categories = new Set(['TypeError', 'RangeError', 'ReferenceError', 'ChunkLoadError', 'SyntaxError'])

export function BrowserDiagnostics() {
    useEffect(() => {
        const last = new Map<string, number>()
        function report(kind: 'runtime' | 'promise' | 'network' | 'timeout', error?: unknown) {
            try {
                const now = Date.now()
                if (now - (last.get(kind) ?? 0) < 60000) return
                last.set(kind, now)
                const name = error instanceof Error ? error.name : ''
                const category = categories.has(name) ? name : 'other'
                const event = { kind, area: area(), category }
                console.warn('Vision', event)
                const token = getAccessToken()
                if (!token) return
                // Avoid recursion, session refresh and redirects on telemetry failures.
                void fetch(env.API_URL.replace(/\/$/, '') + '/client-errors', {
                    method: 'POST',
                    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
                    body: JSON.stringify(event),
                    redirect: 'error',
                    referrerPolicy: 'no-referrer',
                    signal: AbortSignal.timeout(5000),
                }).catch(() => {})
            } catch {
                // Storage or network APIs may be unavailable.
            }
        }
        const runtime = (e: ErrorEvent) => report('runtime', e.error)
        const rejection = (e: PromiseRejectionEvent) => report('promise', e.reason)
        const network = (e: Event) => report(e.type === 'vision-timeout' ? 'timeout' : 'network')
        window.addEventListener('error', runtime)
        window.addEventListener('unhandledrejection', rejection)
        window.addEventListener('vision-network', network)
        window.addEventListener('vision-timeout', network)
        return () => {
            window.removeEventListener('error', runtime)
            window.removeEventListener('unhandledrejection', rejection)
            window.removeEventListener('vision-network', network)
            window.removeEventListener('vision-timeout', network)
        }
    }, [])
    return null
}
