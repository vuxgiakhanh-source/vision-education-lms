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

export function useRead<T>(url: string | null, refresh = 0, interval = 0): { data?: T; error?: string; time?: Date } {
    const [state, setState] = useState<{ url: string; data?: T; error?: string; time?: Date }>()
    useEffect(() => {
        if (!url) return
        const controller = new AbortController()
        let timer: number
        let pending = false
        async function load() {
            if (!url || pending || controller.signal.aborted) return
            window.clearTimeout(timer)
            pending = true
            try {
                const { data } = await adminApi.get<T>(url, { signal: controller.signal })
                if (!controller.signal.aborted) setState({ url, data, time: new Date() })
            } catch (e) {
                if (!controller.signal.aborted) setState({ url, error: message(e) })
            } finally {
                pending = false
                if (interval && !controller.signal.aborted && !document.hidden)
                    timer = window.setTimeout(load, interval)
            }
        }
        if (interval)
            document.addEventListener(
                'visibilitychange',
                () => {
                    if (document.hidden) window.clearTimeout(timer)
                    else void load()
                },
                { signal: controller.signal }
            )
        void load()
        return () => {
            controller.abort()
            window.clearTimeout(timer)
        }
    }, [url, refresh, interval])
    return state?.url === url ? state : {}
}
