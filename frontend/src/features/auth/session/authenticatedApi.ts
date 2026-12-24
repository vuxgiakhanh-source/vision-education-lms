import { CanceledError, isAxiosError, type InternalAxiosRequestConfig } from 'axios'
import { api, retryOnServiceUnavailable } from '../../../lib/axios'
import { clearAccessToken, getAccessToken, refreshAccessToken, tokenUserId } from './accessToken'

export const authenticatedApi = api.create()

// Lần gửi lại đi qua authenticatedApi.request nên vẫn chạy interceptor gắn token mới nhất.
retryOnServiceUnavailable(authenticatedApi)

// A live attempt authenticates its saves and submission separately. A background
// 401 must not navigate away before the student can finish and read the receipt.
let attempt: { userId: number; expiredToken?: string } | undefined

function returnToLogin() {
    clearAccessToken(true)
    if (window.location.pathname !== '/login') window.location.href = '/login'
}

export function deferLoginDuringAttempt() {
    const userId = tokenUserId(getAccessToken())
    if (userId === null) return
    const current: NonNullable<typeof attempt> = { userId }
    attempt = current
    return () => {
        if (attempt !== current) return
        attempt = undefined
        if (current.expiredToken && current.expiredToken === getAccessToken()) returnToLogin()
    }
}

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
        let fresh: string | null
        try {
            fresh = await refreshAccessToken(sentToken)
        } catch {
            // Lỗi mạng hoặc máy chủ khi làm mới: giữ phiên, chỉ báo request này thất bại.
            return Promise.reject(error)
        }
        if (fresh) {
            config.retriedAfterRefresh = true
            return authenticatedApi.request(config)
        }
    }

    const currentToken = getAccessToken()
    if (currentToken && sentToken === currentToken) {
        if (!accountLocked && attempt && attempt.userId === tokenUserId(currentToken)) {
            attempt.expiredToken = currentToken
        } else {
            returnToLogin()
        }
    }

    return Promise.reject(error)
})
