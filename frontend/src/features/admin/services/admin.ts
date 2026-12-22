import { useScreenCache } from './workspace'
import { isAxiosError } from 'axios'
import { useEffect, useState } from 'react'
import { authenticatedApi } from '../../auth/session/authenticatedApi'

export const adminApi = authenticatedApi
export function message(error: unknown) {
    const detail = isAxiosError(error) ? error.response?.data?.detail : undefined
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) return 'Thông tin chưa hợp lệ. Kiểm tra các trường và khoảng thời gian.'
    return 'Không thể kết nối máy chủ. Hãy thử lại.'
}

type Snapshot<T> = { url: string; data?: T; error?: string; time?: Date; cached?: boolean }

export function useRead<T>(url: string | null, refresh = 0, keepOnFailure = false): Partial<Snapshot<T>> {
    const cache = useScreenCache()
    const [state, setState] = useState<Snapshot<T> | undefined>(() => {
        const saved = url ? cache?.read<Snapshot<T>>(url) : undefined
        return saved && { ...saved, cached: true }
    })
    useEffect(() => {
        if (!url) return
        const controller = new AbortController()
        const signal = controller.signal
        let pending = false
        async function load() {
            if (pending || signal.aborted || !url) return
            pending = true
            try {
                const { data } = await adminApi.get<T>(url, { signal })
                if (signal.aborted) return
                const snapshot = { url, data, time: new Date() }
                cache?.remember(url, snapshot)
                setState(snapshot)
            } catch (e) {
                if (signal.aborted) return
                const status = isAxiosError(e) ? e.response?.status : undefined
                const transient = !status || status >= 500 || status === 408 || status === 429
                cache?.forget(url)
                setState((prev) =>
                    keepOnFailure && transient && prev?.url === url && prev.data !== undefined
                        ? { ...prev, error: message(e) }
                        : { url, error: message(e) }
                )
            } finally {
                pending = false
            }
        }
        if (keepOnFailure) {
            window.addEventListener('online', load, { signal })
            document.addEventListener(
                'visibilitychange',
                () => {
                    if (!document.hidden) void load()
                },
                { signal }
            )
        }
        void load()
        return () => controller.abort()
    }, [cache, url, refresh, keepOnFailure])
    return state?.url === url ? state : {}
}
