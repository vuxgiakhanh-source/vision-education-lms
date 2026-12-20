import { CanceledError, isAxiosError, type InternalAxiosRequestConfig } from 'axios'
import { api, retryOnServiceUnavailable } from '../../../lib/axios'
import { clearAccessToken, getAccessToken, refreshAccessToken, tokenUserId } from './accessToken'

export const authenticatedApi = api.create()

// Lần gửi lại đi qua authenticatedApi.request nên vẫn chạy interceptor gắn token mới nhất.
retryOnServiceUnavailable(authenticatedApi)

type SessionRequest = InternalAxiosRequestConfig & {
    sessionToken?: string | null
    retriedAfterRefresh?: boolean
}

authenticatedApi.interceptors.request.use((config: SessionRequest) => {
    if (typeof window === 'undefined') return config

    const token = getAccessToken()
    if (config.sessionToken !== undefined && config.sessionToken !== token) {
        const previousUser = tokenUserId(config.sessionToken)
        if (previousUser === null || tokenUserId(token) !== previousUser) {
            throw new CanceledError('Phiên đăng nhập đã thay đổi.')
        }
    }
    config.sessionToken = token
    if (token) config.headers.set('Authorization', `Bearer ${token}`)
    return config
})

authenticatedApi.interceptors.response.use(undefined, async (error: unknown) => {
    if (typeof window === 'undefined' || !isAxiosError<{ detail?: { code?: string } }>(error)) {
        return Promise.reject(error)
    }

    const { response } = error
    const config: SessionRequest | undefined = error.config
    // A rejected SSE connection also returns its JSON error as a stream.
    if (response?.status === 403 && config?.responseType === 'stream' && response.data instanceof ReadableStream) {
        try {
            response.data = await new Response(response.data).json()
        } catch {
            return Promise.reject(error)
        }
    }
    const accountLocked = response?.status === 403 && response.data?.detail?.code === 'ACCOUNT_LOCKED'
    if (response?.status !== 401 && !accountLocked) return Promise.reject(error)

    const sentAuthorization = config?.headers.get('Authorization')
    const sentToken = typeof sentAuthorization === 'string' ? sentAuthorization.replace(/^Bearer /, '') : null
    if (response?.status === 401 && config && sentToken && !config.retriedAfterRefresh) {
        const fresh = await refreshAccessToken(sentToken)
        if (fresh) {
            config.retriedAfterRefresh = true
            return authenticatedApi.request(config)
        }
    }

    const currentToken = getAccessToken()
    if (currentToken && sentToken === currentToken) {
        clearAccessToken(true)
        if (window.location.pathname !== '/login') window.location.href = '/login'
    }

    return Promise.reject(error)
})
